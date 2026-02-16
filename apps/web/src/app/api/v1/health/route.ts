import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { Redis } from "@upstash/redis";
import { getSupabase } from "@/lib/supabase";
import { createLogger } from "@/lib/logger";

type ServiceStatus = "connected" | "unreachable" | "not_configured";

async function checkDatabase(): Promise<ServiceStatus> {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return "connected";
  } catch (err) {
    createLogger("health").error("DB check failed", err instanceof Error ? err : undefined);
    return "unreachable";
  }
}

async function checkRedis(): Promise<ServiceStatus> {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;

  if (!url || !token) {
    return "not_configured";
  }

  try {
    const redis = new Redis({ url, token });
    await redis.ping();
    return "connected";
  } catch (err) {
    createLogger("health").error("Redis check failed", err instanceof Error ? err : undefined);
    return "unreachable";
  }
}

async function checkStorage(): Promise<ServiceStatus> {
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return "not_configured";
  }

  try {
    const supabase = getSupabase();
    const { error } = await supabase.storage.listBuckets();
    if (error) throw error;
    return "connected";
  } catch (err) {
    createLogger("health").error("Storage check failed", err instanceof Error ? err : undefined);
    return "unreachable";
  }
}

export async function GET() {
  const timestamp = new Date().toISOString();

  const [dbResult, redisResult, storageResult] = await Promise.allSettled([
    checkDatabase(),
    checkRedis(),
    checkStorage(),
  ]);

  const services = {
    database: dbResult.status === "fulfilled" ? dbResult.value : "unreachable" as ServiceStatus,
    redis: redisResult.status === "fulfilled" ? redisResult.value : "unreachable" as ServiceStatus,
    storage: storageResult.status === "fulfilled" ? storageResult.value : "unreachable" as ServiceStatus,
  };

  // A configured service that is unreachable means degraded status
  const hasUnreachable = Object.values(services).some((s) => s === "unreachable");
  const status = hasUnreachable ? "degraded" : "ok";

  return NextResponse.json(
    { status, services, timestamp },
    { status: hasUnreachable ? 503 : 200 }
  );
}
