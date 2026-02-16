import { NextRequest } from "next/server";
import { z } from "zod";
import {
  withAuth,
  withPlatformAdmin,
  apiSuccess,
  apiError,
  parseQuery,
} from "@/lib/api";
import { PaginationSchema } from "@surety/shared";
import { prisma } from "@/lib/db";
import { createLogger } from "@/lib/logger";

// ─── Query Schema ────────────────────────────────────────

const CronLogsQuerySchema = PaginationSchema.extend({
  jobName: z.string().optional(),
  status: z.enum(["success", "error"]).optional(),
});

// ─── Handler ─────────────────────────────────────────────

/**
 * GET /api/v1/admin/cron-logs — List cron execution logs.
 *
 * Query params:
 *   jobName  - filter by job name
 *   status   - filter by status (success, error)
 *   page     - page number (default 1)
 *   pageSize - entries per page (default 25)
 *
 * Platform admin only.
 */
export const GET = withAuth(
  withPlatformAdmin(async (req: NextRequest) => {
    const log = createLogger("admin/cron-logs", req);

    try {
      const { page, pageSize, jobName, status } = parseQuery(
        req,
        CronLogsQuerySchema
      );

      const where: Record<string, unknown> = {};
      if (jobName) where.jobName = jobName;
      if (status) where.status = status;

      const [entries, total, summaries] = await Promise.all([
        prisma.cronExecutionLog.findMany({
          where,
          orderBy: { startedAt: "desc" },
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
        prisma.cronExecutionLog.count({ where }),
        // Per-job summary stats (last 24h)
        prisma.$queryRaw<
          Array<{
            job_name: string;
            total_runs: bigint;
            success_count: bigint;
            error_count: bigint;
            avg_duration_ms: number;
            last_run: Date;
          }>
        >`
          SELECT
            job_name,
            COUNT(*) AS total_runs,
            COUNT(*) FILTER (WHERE status = 'success') AS success_count,
            COUNT(*) FILTER (WHERE status = 'error') AS error_count,
            ROUND(AVG(duration_ms))::int AS avg_duration_ms,
            MAX(started_at) AS last_run
          FROM cron_execution_logs
          WHERE started_at > NOW() - INTERVAL '24 hours'
          GROUP BY job_name
          ORDER BY job_name
        `,
      ]);

      const jobSummaries = summaries.map((s) => ({
        jobName: s.job_name,
        totalRuns: Number(s.total_runs),
        successCount: Number(s.success_count),
        errorCount: Number(s.error_count),
        avgDurationMs: s.avg_duration_ms,
        lastRun: s.last_run,
      }));

      log.info("Cron logs queried", { total, page, jobName, status });

      return apiSuccess({
        entries,
        total,
        page,
        pageSize,
        totalPages: Math.ceil(total / pageSize),
        jobSummaries,
      });
    } catch (err) {
      log.error(
        "Failed to query cron logs",
        err instanceof Error ? err : undefined
      );
      return apiError("INTERNAL_ERROR", "Failed to query cron logs", 500);
    }
  })
);
