import { prisma } from "@/lib/db";
import { withCronLogging } from "@/lib/cron";

/**
 * GET /api/v1/cron/refresh-views
 *
 * Safety net: force-refresh materialized views on a schedule.
 * Catches any missed fire-and-forget refreshes.
 */
export const GET = withCronLogging("refresh-views", async () => {
  const start = Date.now();
  await prisma.$queryRaw`REFRESH MATERIALIZED VIEW CONCURRENTLY principal_report_summaries`;
  const refreshDurationMs = Date.now() - start;

  return { refreshed: true, refreshDurationMs };
});
