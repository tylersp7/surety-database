import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { withAuth, withPlatformAdmin, apiSuccess, apiError } from "@/lib/api";
import { createLogger } from "@/lib/logger";

/**
 * GET /api/v1/admin/search-analytics — Aggregated match feedback analytics.
 *
 * Returns confirmation rates by match tier, top rejected queries,
 * daily volume for the last 30 days, and overall summary.
 * Platform admin only.
 */
export const GET = withAuth(
  withPlatformAdmin(async () => {
    try {
      const thirtyDaysAgo = new Date();
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

      const [tierConfirmed, tierRejected, rejectedQueries, dailyVolume] =
        await Promise.all([
          // Count confirmed feedback grouped by tier
          prisma.principalMatchFeedback.groupBy({
            by: ["matchTier"],
            where: { confirmed: true },
            _count: true,
          }),

          // Count rejected feedback grouped by tier
          prisma.principalMatchFeedback.groupBy({
            by: ["matchTier"],
            where: { confirmed: false },
            _count: true,
          }),

          // Top 10 queries with the most rejections
          prisma.principalMatchFeedback.groupBy({
            by: ["searchQuery"],
            where: { confirmed: false },
            _count: true,
            orderBy: { _count: { searchQuery: "desc" } },
            take: 10,
          }),

          // Daily aggregation for the last 30 days via raw SQL
          prisma.$queryRaw<
            Array<{
              date: Date;
              total: bigint;
              confirmed: bigint;
              rejected: bigint;
            }>
          >`
            SELECT
              DATE(created_at) AS date,
              COUNT(*)::bigint AS total,
              COUNT(*) FILTER (WHERE confirmed = true)::bigint AS confirmed,
              COUNT(*) FILTER (WHERE confirmed = false)::bigint AS rejected
            FROM principal_match_feedback
            WHERE created_at >= ${thirtyDaysAgo}
            GROUP BY DATE(created_at)
            ORDER BY DATE(created_at) ASC
          `,
        ]);

      // Build byTier map: merge confirmed and rejected counts per tier
      const confirmedMap = new Map(
        tierConfirmed.map((r) => [r.matchTier, r._count])
      );
      const rejectedMap = new Map(
        tierRejected.map((r) => [r.matchTier, r._count])
      );
      const allTiers = new Set([
        ...confirmedMap.keys(),
        ...rejectedMap.keys(),
      ]);

      const byTier: Record<
        string,
        { total: number; confirmed: number; rejected: number; confirmRate: number }
      > = {};

      let totalFeedback = 0;
      let totalConfirmed = 0;

      for (const tier of allTiers) {
        const confirmed = confirmedMap.get(tier) ?? 0;
        const rejected = rejectedMap.get(tier) ?? 0;
        const total = confirmed + rejected;
        totalFeedback += total;
        totalConfirmed += confirmed;
        byTier[tier] = {
          total,
          confirmed,
          rejected,
          confirmRate: total > 0 ? Math.round((confirmed / total) * 10000) / 10000 : 0,
        };
      }

      // Build topRejectedQueries — enrich with total count for each query
      // We need total counts for each rejected query to show rejection vs total
      const rejectedQueryStrings = rejectedQueries.map((r) => r.searchQuery);
      const totalByQuery =
        rejectedQueryStrings.length > 0
          ? await prisma.principalMatchFeedback.groupBy({
              by: ["searchQuery"],
              where: { searchQuery: { in: rejectedQueryStrings } },
              _count: true,
            })
          : [];

      const totalByQueryMap = new Map(
        totalByQuery.map((r) => [r.searchQuery, r._count])
      );

      const topRejectedQueries = rejectedQueries.map((r) => ({
        searchQuery: r.searchQuery,
        rejections: r._count,
        total: totalByQueryMap.get(r.searchQuery) ?? r._count,
      }));

      // Build volumeOverTime from raw query results
      const volumeOverTime = dailyVolume.map((row) => ({
        date:
          row.date instanceof Date
            ? row.date.toISOString().split("T")[0]
            : String(row.date),
        total: Number(row.total),
        confirmed: Number(row.confirmed),
        rejected: Number(row.rejected),
      }));

      return apiSuccess({
        byTier,
        topRejectedQueries,
        volumeOverTime,
        summary: {
          totalFeedback,
          overallConfirmRate:
            totalFeedback > 0
              ? Math.round((totalConfirmed / totalFeedback) * 10000) / 10000
              : 0,
        },
      });
    } catch (err) {
      createLogger("admin/search-analytics").error("Failed to fetch search analytics", err instanceof Error ? err : undefined);
      return apiError("INTERNAL_ERROR", "Failed to fetch search analytics", 500);
    }
  })
);
