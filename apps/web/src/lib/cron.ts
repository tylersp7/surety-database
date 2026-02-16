import { NextRequest, NextResponse } from "next/server";
import { prisma } from "./db";
import { createLogger } from "./logger";

type CronResult = Record<string, unknown>;

type CronHandler = (
  req: NextRequest,
  log: ReturnType<typeof createLogger>
) => Promise<CronResult>;

/**
 * Wraps a cron job handler with:
 * - CRON_SECRET auth verification
 * - Execution timing
 * - Structured logging
 * - CronExecutionLog DB entry (fire-and-forget)
 * - Standard error handling
 */
export function withCronLogging(jobName: string, handler: CronHandler) {
  return async (req: NextRequest): Promise<NextResponse> => {
    const authHeader = req.headers.get("authorization");
    const cronSecret = process.env.CRON_SECRET;
    if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const log = createLogger(`cron/${jobName}`, req);
    const startedAt = new Date();

    try {
      const result = await handler(req, log);
      const durationMs = Date.now() - startedAt.getTime();

      log.info(`${jobName} complete`, { durationMs, ...result });

      // Fire-and-forget DB log
      try {
        prisma.cronExecutionLog
          .create({
            data: {
              jobName,
              startedAt,
              durationMs,
              status: "success",
              result: JSON.parse(JSON.stringify(result)),
            },
          })
          .catch(() => {});
      } catch {
        // cronExecutionLog model may not exist yet (tests, pre-migration)
      }

      return NextResponse.json(result);
    } catch (err) {
      const durationMs = Date.now() - startedAt.getTime();
      const errorMessage =
        err instanceof Error ? err.message : "Unknown error";

      log.error(`${jobName} failed`, err instanceof Error ? err : undefined);

      // Fire-and-forget DB log
      try {
        prisma.cronExecutionLog
          .create({
            data: {
              jobName,
              startedAt,
              durationMs,
              status: "error",
              errorMessage,
            },
          })
          .catch(() => {});
      } catch {
        // cronExecutionLog model may not exist yet
      }

      return NextResponse.json({ error: "Internal error" }, { status: 500 });
    }
  };
}
