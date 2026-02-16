import { NextRequest } from "next/server";
import { withAuth, withPlatformAdmin, apiSuccess, apiError } from "@/lib/api";
import { prisma } from "@/lib/db";
import { createLogger } from "@/lib/logger";

// ─── Types ──────────────────────────────────────────────

interface SuspiciousEntityPayload {
  newPrincipalId?: string;
  newPrincipalName?: string;
  oldPrincipalId?: string;
  oldPrincipalName?: string;
  score?: number;
  reasons?: string[];
}

// ─── Handler ─────────────────────────────────────────────

/**
 * GET /api/v1/admin/alerts — List suspicious entity alerts.
 *
 * Queries webhookOutbox entries where eventType = 'suspicious_entity',
 * extracts payload fields for display.
 *
 * Platform admin only.
 */
export const GET = withAuth(
  withPlatformAdmin(async (req: NextRequest) => {
    const log = createLogger("admin/alerts", req);

    try {
      const entries = await prisma.webhookOutbox.findMany({
        where: { eventType: "suspicious_entity" },
        orderBy: { createdAt: "desc" },
        take: 50,
        select: {
          id: true,
          payload: true,
          status: true,
          createdAt: true,
        },
      });

      const alerts = entries.map((entry) => {
        const payload = (entry.payload ?? {}) as SuspiciousEntityPayload;

        return {
          id: entry.id,
          status: entry.status,
          createdAt: entry.createdAt,
          newPrincipalId: payload.newPrincipalId ?? null,
          newPrincipalName: payload.newPrincipalName ?? "Unknown",
          oldPrincipalId: payload.oldPrincipalId ?? null,
          oldPrincipalName: payload.oldPrincipalName ?? "Unknown",
          score: payload.score ?? 0,
          reasons: payload.reasons ?? [],
        };
      });

      log.info("Suspicious entity alerts queried", { count: alerts.length });

      return apiSuccess({ alerts });
    } catch (err) {
      log.error(
        "Failed to query suspicious entity alerts",
        err instanceof Error ? err : undefined
      );
      return apiError(
        "INTERNAL_ERROR",
        "Failed to query suspicious entity alerts",
        500
      );
    }
  })
);
