import { NextRequest } from "next/server";
import { z } from "zod";
import { withAuth, withPlatformAdmin, apiSuccess, apiError, parseQuery } from "@/lib/api";
import { PaginationSchema } from "@surety/shared";
import { prisma } from "@/lib/db";
import { createLogger } from "@/lib/logger";

// ─── Query Schema ────────────────────────────────────────

const WebhookQuerySchema = PaginationSchema.extend({
  status: z.enum(["pending", "failed", "sent"]).optional(),
});

// ─── Handler ─────────────────────────────────────────────

/**
 * GET /api/v1/admin/webhooks — List webhook outbox entries.
 *
 * Query params:
 *   status   - filter by status (pending, failed, sent)
 *   page     - page number (default 1)
 *   pageSize - entries per page (default 25)
 *
 * Platform admin only.
 */
export const GET = withAuth(
  withPlatformAdmin(async (req: NextRequest) => {
    const log = createLogger("admin/webhooks", req);

    try {
      const { page, pageSize, status } = parseQuery(req, WebhookQuerySchema);

      const where = status ? { status } : {};

      const [entries, total] = await Promise.all([
        prisma.webhookOutbox.findMany({
          where,
          orderBy: { createdAt: "desc" },
          skip: (page - 1) * pageSize,
          take: pageSize,
          select: {
            id: true,
            eventType: true,
            webhookUrl: true,
            status: true,
            attempts: true,
            maxAttempts: true,
            lastError: true,
            createdAt: true,
            sentAt: true,
          },
        }),
        prisma.webhookOutbox.count({ where }),
      ]);

      log.info("Webhook outbox queried", { total, page, status });

      return apiSuccess({
        entries,
        total,
        page,
        pageSize,
        totalPages: Math.ceil(total / pageSize),
      });
    } catch (err) {
      log.error(
        "Failed to query webhook outbox",
        err instanceof Error ? err : undefined
      );
      return apiError("INTERNAL_ERROR", "Failed to query webhook outbox", 500);
    }
  })
);
