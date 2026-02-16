import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { createLogger } from "@/lib/logger";

const BATCH_SIZE = 10;
const CLEANUP_AGE_DAYS = 7;

/**
 * GET /api/v1/cron/process-outbox — Process pending webhook notifications.
 *
 * Called by Vercel Cron every minute. Picks up pending/failed entries,
 * attempts delivery, and applies exponential backoff on failure.
 *
 * Protected by CRON_SECRET header (Vercel sets this automatically for cron jobs).
 */
export async function GET(req: NextRequest) {
  // Verify cron secret (Vercel automatically adds this header for cron jobs)
  const authHeader = req.headers.get("authorization");
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const now = new Date();
  let processed = 0;
  let succeeded = 0;
  let failed = 0;

  try {
    // Fetch entries ready for delivery using raw SQL to compare attempts < max_attempts
    const eligible = await prisma.$queryRaw<
      Array<{
        id: string;
        event_type: string;
        payload: unknown;
        webhook_url: string;
        attempts: number;
        max_attempts: number;
        status: string;
      }>
    >`
      SELECT id, event_type, payload, webhook_url, attempts, max_attempts, status
      FROM webhook_outbox
      WHERE status IN ('pending', 'failed')
        AND next_retry_at <= ${now}
        AND attempts < max_attempts
      ORDER BY created_at ASC
      LIMIT ${BATCH_SIZE}
    `;

    for (const entry of eligible) {
      processed++;
      try {
        const res = await fetch(entry.webhook_url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(entry.payload),
          signal: AbortSignal.timeout(10000), // 10s timeout
        });

        if (res.ok) {
          await prisma.webhookOutbox.update({
            where: { id: entry.id },
            data: { status: "sent", sentAt: new Date() },
          });
          succeeded++;
        } else {
          const errorText = await res.text().catch(() => "Unknown error");
          await markFailed(entry.id, entry.attempts, `HTTP ${res.status}: ${errorText.slice(0, 200)}`);
          failed++;
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : "Unknown error";
        await markFailed(entry.id, entry.attempts, message);
        failed++;
      }
    }

    // Cleanup: delete sent entries older than 7 days
    const cutoff = new Date(now.getTime() - CLEANUP_AGE_DAYS * 24 * 60 * 60 * 1000);
    const { count: cleaned } = await prisma.webhookOutbox.deleteMany({
      where: { status: "sent", sentAt: { lt: cutoff } },
    });

    return NextResponse.json({
      processed,
      succeeded,
      failed,
      cleaned,
    });
  } catch (err) {
    createLogger("cron/process-outbox", req).error("Failed to process outbox", err instanceof Error ? err : undefined);
    return NextResponse.json(
      { error: "Internal error" },
      { status: 500 }
    );
  }
}

/**
 * Mark an outbox entry as failed with exponential backoff.
 * Backoff: 30s, 60s, 120s, ...
 */
async function markFailed(id: string, currentAttempts: number, error: string) {
  const nextAttempts = currentAttempts + 1;
  const backoffMs = Math.pow(2, currentAttempts) * 30 * 1000;

  await prisma.webhookOutbox.update({
    where: { id },
    data: {
      attempts: nextAttempts,
      lastError: error.slice(0, 1000),
      status: nextAttempts >= 3 ? "failed" : "pending",
      nextRetryAt: new Date(Date.now() + backoffMs),
    },
  });
}
