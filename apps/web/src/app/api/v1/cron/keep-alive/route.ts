import { prisma } from "@/lib/db";
import { getRedis } from "@/lib/redis";
import { getSupabase } from "@/lib/supabase";
import { withCronLogging } from "@/lib/cron";

/**
 * GET /api/v1/cron/keep-alive — Ping all services to keep connections warm.
 *
 * Prevents Supabase from pausing the database on free/pro tiers,
 * validates Redis connectivity, and checks Supabase Storage.
 * Runs every 5 minutes.
 */
export const GET = withCronLogging("keep-alive", async () => {
  const results: Record<string, string> = {};

  // 1. Database ping
  try {
    await prisma.$queryRaw`SELECT 1`;
    results.database = "connected";
  } catch {
    results.database = "unreachable";
  }

  // 2. Redis ping
  const redis = getRedis();
  if (redis) {
    try {
      await redis.ping();
      results.redis = "connected";
    } catch {
      results.redis = "unreachable";
    }
  } else {
    results.redis = "not_configured";
  }

  // 3. Supabase Storage ping
  if (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
    try {
      const supabase = getSupabase();
      const { error } = await supabase.storage.listBuckets();
      if (error) throw error;
      results.storage = "connected";
    } catch {
      results.storage = "unreachable";
    }
  } else {
    results.storage = "not_configured";
  }

  const allHealthy = Object.values(results).every(
    (v) => v === "connected" || v === "not_configured"
  );

  return { healthy: allHealthy, services: results };
});
