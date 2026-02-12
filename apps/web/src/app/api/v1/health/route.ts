import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export async function GET() {
  const timestamp = new Date().toISOString();

  try {
    await prisma.$queryRaw`SELECT 1`;
    return NextResponse.json({ status: "ok", database: "connected", timestamp });
  } catch (err) {
    console.error("[health] DB check failed:", err);
    return NextResponse.json(
      { status: "degraded", database: "unreachable", timestamp },
      { status: 503 }
    );
  }
}
