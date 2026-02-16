import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { createLogger } from "@/lib/logger";

/**
 * GET /api/v1/cron/refresh-views
 *
 * Safety net: force-refresh materialized views on a schedule.
 * Catches any missed fire-and-forget refreshes.
 * Protected by CRON_SECRET.
 */
export async function GET(req: NextRequest) {
  const log = createLogger("cron/refresh-views", req);

  const authHeader = req.headers.get("authorization");
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const start = Date.now();
    await prisma.$queryRaw`REFRESH MATERIALIZED VIEW CONCURRENTLY principal_report_summaries`;
    const durationMs = Date.now() - start;

    log.info("Materialized view refreshed", { durationMs });
    return NextResponse.json({ refreshed: true, durationMs });
  } catch (err) {
    log.error("Failed to refresh materialized view", err instanceof Error ? err : undefined);
    return NextResponse.json({ error: "Refresh failed" }, { status: 500 });
  }
}
