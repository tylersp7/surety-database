import { prisma } from "@/lib/db";
import { withAuth, apiSuccess, apiError, parseQuery } from "@/lib/api";
import { z } from "zod";

const DuplicateQuerySchema = z.object({
  daysBack: z.coerce.number().int().min(1).max(365).default(30),
  threshold: z.coerce.number().min(0.5).max(1.0).default(0.7),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

/**
 * GET /api/v1/admin/principals/duplicates — Find potential duplicate principals.
 *
 * Runs pg_trgm similarity between principals created in the last N days
 * and all other existing principals. Platform admin only.
 *
 * Query params:
 *   daysBack   - How far back to look for new principals (default 30, max 365)
 *   threshold  - Minimum similarity score (default 0.7, min 0.5)
 *   limit      - Max results to return (default 20, max 100)
 *
 * TODO: Replace org_admin check with proper platform admin role.
 */
export const GET = withAuth(async (req, { user }) => {
  // Platform admin allowlist: if PLATFORM_ADMIN_IDS is set, only those users
  // can access this endpoint. If unset, falls through to the role check below.
  const adminIds = (process.env.PLATFORM_ADMIN_IDS ?? "").split(",").filter(Boolean);
  if (adminIds.length > 0 && !adminIds.includes(user.userId)) {
    return apiError("FORBIDDEN", "Platform admin access required", 403);
  }

  // Fallback role check for dev environments where PLATFORM_ADMIN_IDS is unset
  if (adminIds.length === 0 && user.role !== "org_admin") {
    return apiError("FORBIDDEN", "Platform admin access required", 403);
  }

  try {
    const { daysBack, threshold, limit } = parseQuery(
      req,
      DuplicateQuerySchema
    );

    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - daysBack);

    // Find principals created in the time window that have similar names
    // to other existing principals (pg_trgm similarity).
    // Dedup: when both p1 and p2 are new, use id ordering to avoid
    // showing the same pair twice.
    const duplicates = await prisma.$queryRaw<
      Array<{
        new_id: string;
        new_name: string;
        new_state: string | null;
        new_created: Date;
        existing_id: string;
        existing_name: string;
        existing_state: string | null;
        similarity: number;
      }>
    >`
      SELECT
        p1.id AS new_id,
        p1.canonical_name AS new_name,
        p1.state AS new_state,
        p1.created_at AS new_created,
        p2.id AS existing_id,
        p2.canonical_name AS existing_name,
        p2.state AS existing_state,
        similarity(p1.name_normalized, p2.name_normalized) AS similarity
      FROM principals p1
      JOIN principals p2
        ON p1.id != p2.id
        AND similarity(p1.name_normalized, p2.name_normalized) >= ${threshold}
      WHERE p1.created_at >= ${cutoffDate}
        AND (p2.created_at < ${cutoffDate} OR p1.id < p2.id)
      ORDER BY similarity DESC
      LIMIT ${limit}
    `;

    return apiSuccess({
      duplicates: duplicates.map((d) => ({
        newPrincipal: {
          id: d.new_id,
          name: d.new_name,
          state: d.new_state,
          createdAt: d.new_created,
        },
        existingPrincipal: {
          id: d.existing_id,
          name: d.existing_name,
          state: d.existing_state,
        },
        similarity: Math.round(d.similarity * 100) / 100,
      })),
      total: duplicates.length,
    });
  } catch (err) {
    if (err instanceof Error && err.name === "ZodError") {
      return apiError("VALIDATION_ERROR", "Invalid query parameters", 400, err);
    }
    console.error("[admin/principals/duplicates]", err);
    return apiError(
      "INTERNAL_ERROR",
      "Failed to find duplicate principals",
      500
    );
  }
});
