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

const FeinValidationsQuerySchema = PaginationSchema.extend({
  isValid: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
  provider: z.string().optional(),
});

/**
 * GET /api/v1/admin/fein-validations — Browse FEIN validation cache.
 *
 * Returns paginated cache entries, aggregate stats, and shared-FEIN flags.
 * Platform admin only.
 */
export const GET = withAuth(
  withPlatformAdmin(async (req: NextRequest) => {
    const log = createLogger("admin/fein-validations", req);

    try {
      const { page, pageSize, isValid, provider } = parseQuery(
        req,
        FeinValidationsQuerySchema
      );

      const where: Record<string, unknown> = {};
      if (isValid !== undefined) where.isValid = isValid;
      if (provider) where.provider = provider;

      const [entries, total, stats, sharedFeins] = await Promise.all([
        // Paginated entries
        prisma.feinValidationCache.findMany({
          where,
          orderBy: { validatedAt: "desc" },
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
        prisma.feinValidationCache.count({ where }),
        // Aggregate stats
        prisma.$queryRaw<
          Array<{
            total_validated: bigint;
            valid_count: bigint;
            invalid_count: bigint;
            expired_count: bigint;
          }>
        >`
          SELECT
            COUNT(*) AS total_validated,
            COUNT(*) FILTER (WHERE is_valid = true) AS valid_count,
            COUNT(*) FILTER (WHERE is_valid = false) AS invalid_count,
            COUNT(*) FILTER (WHERE expires_at < NOW()) AS expired_count
          FROM fein_validation_cache
        `,
        // FEINs shared by multiple principals (potential evasion)
        prisma.$queryRaw<
          Array<{
            fein: string;
            principal_count: bigint;
            names: string;
          }>
        >`
          SELECT p.fein, COUNT(*)::bigint AS principal_count,
                 STRING_AGG(p.canonical_name, ', ' ORDER BY p.canonical_name) AS names
          FROM principals p
          WHERE p.fein IS NOT NULL
          GROUP BY p.fein
          HAVING COUNT(*) > 1
          ORDER BY COUNT(*) DESC
          LIMIT 20
        `,
      ]);

      const s = stats[0];
      const totalValidated = Number(s?.total_validated ?? 0);

      log.info("FEIN validations queried", { total, page });

      return apiSuccess({
        entries,
        total,
        page,
        pageSize,
        totalPages: Math.ceil(total / pageSize),
        stats: {
          totalValidated,
          validCount: Number(s?.valid_count ?? 0),
          invalidCount: Number(s?.invalid_count ?? 0),
          expiredCount: Number(s?.expired_count ?? 0),
          validRate: totalValidated > 0
            ? Math.round((Number(s?.valid_count ?? 0) / totalValidated) * 100) / 100
            : null,
        },
        sharedFeins: sharedFeins.map((f) => ({
          fein: f.fein,
          principalCount: Number(f.principal_count),
          principalNames: f.names,
        })),
      });
    } catch (err) {
      log.error(
        "Failed to query FEIN validations",
        err instanceof Error ? err : undefined
      );
      return apiError("INTERNAL_ERROR", "Failed to query FEIN validations", 500);
    }
  })
);
