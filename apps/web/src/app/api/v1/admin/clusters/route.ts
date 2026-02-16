import { NextRequest } from "next/server";
import { withAuth, withPlatformAdmin, apiSuccess, apiError } from "@/lib/api";
import { prisma } from "@/lib/db";
import { createLogger } from "@/lib/logger";

// ─── Types ──────────────────────────────────────────────

interface SharedAssociateRow {
  name_normalized: string;
  display_name: string;
  relationship: string;
  principal_ids: string[];
  principal_count: bigint;
}

interface ClusterPrincipal {
  id: string;
  canonicalName: string;
  state: string | null;
  principalType: string;
  totalReports: number;
  paidClaimCount: number;
  createdAt: string;
}

// ─── Risk Scoring ───────────────────────────────────────

/**
 * Calculate risk score for a cluster (0-100).
 *
 * - Base: 10 points per shared principal beyond the first
 * - +20 if any principal has paid claims
 * - +10 per principal with paid claims beyond the first
 * - +15 if any principals were created within 90 days of each other
 * - Capped at 100
 */
function calculateRiskScore(principals: ClusterPrincipal[]): number {
  let score = 0;

  // Base: 10 per principal beyond the first
  score += (principals.length - 1) * 10;

  // Paid claims scoring
  const principalsWithClaims = principals.filter((p) => p.paidClaimCount > 0);
  if (principalsWithClaims.length > 0) {
    score += 20;
    score += Math.max(0, principalsWithClaims.length - 1) * 10;
  }

  // Temporal proximity: any pair created within 90 days?
  const NINETY_DAYS_MS = 90 * 24 * 60 * 60 * 1000;
  const dates = principals.map((p) => new Date(p.createdAt).getTime());
  let hasTemporalProximity = false;

  for (let i = 0; i < dates.length && !hasTemporalProximity; i++) {
    for (let j = i + 1; j < dates.length; j++) {
      if (Math.abs(dates[i] - dates[j]) <= NINETY_DAYS_MS) {
        hasTemporalProximity = true;
        break;
      }
    }
  }

  if (hasTemporalProximity) {
    score += 15;
  }

  return Math.min(score, 100);
}

// ─── Handler ────────────────────────────────────────────

/**
 * GET /api/v1/admin/clusters — Detect shell company clusters and registered agent patterns.
 *
 * Finds associates (by normalized name) who appear on multiple principals,
 * loads the connected principals with report counts, and scores each cluster.
 *
 * Query params:
 *   minShared - minimum shared principals for a cluster (default 2)
 *   limit     - max clusters to return (default 50, max 200)
 *   type      - "all" | "registered_agent" (default "all")
 *
 * Platform admin only.
 */
export const GET = withAuth(
  withPlatformAdmin(async (req: NextRequest) => {
    const log = createLogger("admin/clusters", req);

    try {
      // Parse query params
      const { searchParams } = req.nextUrl;
      const minShared = Math.max(
        2,
        parseInt(searchParams.get("minShared") ?? "2", 10) || 2
      );
      const limit = Math.min(
        200,
        Math.max(1, parseInt(searchParams.get("limit") ?? "50", 10) || 50)
      );
      const type = searchParams.get("type") ?? "all";

      log.info("Searching for clusters", { minShared, limit, type });

      // ── Core query: find associates appearing on 2+ principals ──
      let sharedAssociates: SharedAssociateRow[];

      if (type === "registered_agent") {
        sharedAssociates = await prisma.$queryRaw<SharedAssociateRow[]>`
          SELECT
            pa.name_normalized,
            pa.name AS display_name,
            pa.relationship,
            array_agg(DISTINCT pa.principal_id) AS principal_ids,
            COUNT(DISTINCT pa.principal_id) AS principal_count
          FROM principal_associates pa
          WHERE pa.relationship = 'registered_agent'
          GROUP BY pa.name_normalized, pa.name, pa.relationship
          HAVING COUNT(DISTINCT pa.principal_id) >= ${minShared}
          ORDER BY COUNT(DISTINCT pa.principal_id) DESC
          LIMIT ${limit}
        `;
      } else {
        sharedAssociates = await prisma.$queryRaw<SharedAssociateRow[]>`
          SELECT
            pa.name_normalized,
            pa.name AS display_name,
            pa.relationship,
            array_agg(DISTINCT pa.principal_id) AS principal_ids,
            COUNT(DISTINCT pa.principal_id) AS principal_count
          FROM principal_associates pa
          GROUP BY pa.name_normalized, pa.name, pa.relationship
          HAVING COUNT(DISTINCT pa.principal_id) >= ${minShared}
          ORDER BY COUNT(DISTINCT pa.principal_id) DESC
          LIMIT ${limit}
        `;
      }

      log.info("Found shared associates", {
        count: sharedAssociates.length,
      });

      if (sharedAssociates.length === 0) {
        return apiSuccess({ clusters: [], total: 0 });
      }

      // ── Gather all unique principal IDs across all clusters ──
      const allPrincipalIds = [
        ...new Set(sharedAssociates.flatMap((sa) => sa.principal_ids)),
      ];

      // ── Load principals with report counts ──
      const principals = await prisma.principal.findMany({
        where: { id: { in: allPrincipalIds } },
        select: {
          id: true,
          canonicalName: true,
          state: true,
          principalType: true,
          createdAt: true,
          _count: {
            select: { reports: true },
          },
        },
      });

      // ── Load paid claim counts per principal via raw SQL ──
      // Using $queryRaw to avoid Prisma groupBy _count type complexity
      const paidClaimRows = await prisma.$queryRaw<
        Array<{ principal_id: string; cnt: bigint }>
      >`
        SELECT principal_id, COUNT(*)::bigint AS cnt
        FROM reports
        WHERE principal_id = ANY(${allPrincipalIds}::uuid[])
          AND event_type = 'paid_claim'
          AND status IN ('pending_approval', 'published')
        GROUP BY principal_id
      `;

      const paidClaimMap = new Map(
        paidClaimRows.map((r) => [r.principal_id, Number(r.cnt)])
      );

      // ── Build principal lookup ──
      const principalMap = new Map<string, ClusterPrincipal>(
        principals.map((p) => [
          p.id,
          {
            id: p.id,
            canonicalName: p.canonicalName,
            state: p.state,
            principalType: p.principalType as string,
            totalReports: p._count.reports,
            paidClaimCount: paidClaimMap.get(p.id) ?? 0,
            createdAt: p.createdAt.toISOString(),
          },
        ])
      );

      // ── Assemble clusters ──
      const clusters = sharedAssociates.map((sa) => {
        const clusterPrincipals = sa.principal_ids
          .map((id) => principalMap.get(id))
          .filter((p): p is ClusterPrincipal => p !== undefined);

        return {
          sharedAssociate: {
            name: sa.display_name,
            nameNormalized: sa.name_normalized,
            relationship: sa.relationship,
          },
          principals: clusterPrincipals,
          principalCount: Number(sa.principal_count),
          riskScore: calculateRiskScore(clusterPrincipals),
        };
      });

      // Sort by risk score descending, then by principal count descending
      clusters.sort(
        (a, b) =>
          b.riskScore - a.riskScore || b.principalCount - a.principalCount
      );

      log.info("Clusters assembled", {
        total: clusters.length,
        highRisk: clusters.filter((c) => c.riskScore >= 50).length,
      });

      return apiSuccess({
        clusters,
        total: clusters.length,
      });
    } catch (err) {
      log.error(
        "Failed to detect clusters",
        err instanceof Error ? err : undefined
      );
      return apiError("INTERNAL_ERROR", "Failed to detect clusters", 500);
    }
  })
);
