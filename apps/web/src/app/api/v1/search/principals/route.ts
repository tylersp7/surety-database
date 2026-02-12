import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import {
  withAuth,
  withVerifiedOrg,
  apiSuccess,
  apiError,
  parseBody,
} from "@/lib/api";
import {
  SearchPrincipalsSchema,
  normalizePrincipalName,
  normalizeLicenseNumber,
  MATCH_THRESHOLD_STRONG,
  MATCH_THRESHOLD_FUZZY_MIN,
  MATCH_STATE_BOOST,
  MATCH_SCORE_CAP,
} from "@surety/shared";
import type { PrincipalSearchResult } from "@surety/shared";
import { logAudit } from "@/lib/audit";

/**
 * POST /api/v1/search/principals — Search for principals with 3-tier matching.
 *
 * Tier 1 (deterministic): exact license number → score 1.00
 * Tier 2 (strong): exact normalized name + state → score 0.92
 * Tier 3 (fuzzy): pg_trgm similarity ≥ 0.55, state match +0.10
 *
 * Every search is audit logged.
 */
export const POST = withAuth(
  withVerifiedOrg(async (req, { user }) => {
    try {
      const data = await parseBody(req, SearchPrincipalsSchema);
      const nameNormalized = normalizePrincipalName(data.query);
      const results: PrincipalSearchResult[] = [];
      const seenIds = new Set<string>();

      // ─── Tier 1: Deterministic (license number) ───
      if (data.licenseNumber) {
        const normalized = normalizeLicenseNumber(data.licenseNumber);
        const identifierMatches = await prisma.principalIdentifier.findMany({
          where: {
            idType: "contractor_license",
            idValue: normalized,
            ...(data.state ? { idState: data.state } : {}),
          },
          include: {
            principal: {
              include: {
                reports: {
                  where: { status: { in: ["published", "amended"] } },
                  select: { eventType: true, eventDate: true },
                },
              },
            },
          },
        });

        for (const match of identifierMatches) {
          if (!seenIds.has(match.principal.id)) {
            seenIds.add(match.principal.id);
            results.push(
              buildResult(match.principal, 1.0, "deterministic")
            );
          }
        }
      }

      // ─── Tier 2: Strong (exact normalized name + state) ───
      const exactMatches = await prisma.principal.findMany({
        where: {
          nameNormalized,
          ...(data.state ? { state: data.state } : {}),
        },
        include: {
          reports: {
            where: { status: { in: ["published", "amended"] } },
            select: { eventType: true, eventDate: true },
          },
        },
      });

      for (const match of exactMatches) {
        if (!seenIds.has(match.id)) {
          seenIds.add(match.id);
          results.push(
            buildResult(match, MATCH_THRESHOLD_STRONG, "strong")
          );
        }
      }

      // ─── Tier 3: Fuzzy (pg_trgm) ───
      const fuzzyResults = await prisma.$queryRaw<
        Array<{
          id: string;
          canonical_name: string;
          name_normalized: string;
          state: string | null;
          principal_type: string;
          sim: number;
        }>
      >`
        SELECT p.id, p.canonical_name, p.name_normalized, p.state, p.principal_type,
               similarity(p.name_normalized, ${nameNormalized}) AS sim
        FROM principals p
        WHERE similarity(p.name_normalized, ${nameNormalized}) >= ${MATCH_THRESHOLD_FUZZY_MIN}
        ORDER BY sim DESC
        LIMIT 20
      `;

      for (const row of fuzzyResults) {
        if (seenIds.has(row.id)) continue;
        seenIds.add(row.id);

        let score = row.sim;
        if (data.state && row.state === data.state) {
          score = Math.min(score + MATCH_STATE_BOOST, MATCH_SCORE_CAP);
        }

        const reports = await prisma.report.findMany({
          where: {
            principalId: row.id,
            status: { in: ["published", "amended"] },
          },
          select: { eventType: true, eventDate: true },
        });

        results.push({
          principalId: row.id,
          canonicalName: row.canonical_name,
          state: row.state,
          matchConfidence: Math.round(score * 100) / 100,
          matchTier: "fuzzy",
          summary: buildSummary(reports),
        });
      }

      // Also search aliases
      const aliasResults = await prisma.$queryRaw<
        Array<{
          principal_id: string;
          alias: string;
          sim: number;
        }>
      >`
        SELECT a.principal_id, a.alias,
               similarity(a.alias_normalized, ${nameNormalized}) AS sim
        FROM principal_aliases a
        WHERE similarity(a.alias_normalized, ${nameNormalized}) >= ${MATCH_THRESHOLD_FUZZY_MIN}
        ORDER BY sim DESC
        LIMIT 10
      `;

      for (const row of aliasResults) {
        if (seenIds.has(row.principal_id)) continue;
        seenIds.add(row.principal_id);

        const principal = await prisma.principal.findUnique({
          where: { id: row.principal_id },
          include: {
            reports: {
              where: { status: { in: ["published", "amended"] } },
              select: { eventType: true, eventDate: true },
            },
          },
        });

        if (principal) {
          let score = row.sim;
          if (data.state && principal.state === data.state) {
            score = Math.min(score + MATCH_STATE_BOOST, MATCH_SCORE_CAP);
          }

          results.push({
            principalId: principal.id,
            canonicalName: principal.canonicalName,
            state: principal.state,
            matchConfidence: Math.round(score * 100) / 100,
            matchTier: "fuzzy",
            summary: buildSummary(principal.reports),
          });
        }
      }

      // Sort by confidence desc, paginate
      results.sort((a, b) => b.matchConfidence - a.matchConfidence);
      const paginated = results.slice(0, data.pageSize);

      // Audit log
      logAudit(user, "search", req, {
        query: data.query,
        state: data.state,
        licenseNumber: data.licenseNumber,
        resultCount: results.length,
      });

      return apiSuccess({
        results: paginated,
        total: results.length,
        warnings:
          results.length > 0
            ? [
                "Results may include similar names. Confirm license number when available.",
              ]
            : [],
      });
    } catch (err) {
      if (err instanceof Error && err.name === "ZodError") {
        return apiError("VALIDATION_ERROR", "Invalid request body", 400, err);
      }
      console.error("[search/principals]", err);
      return apiError("INTERNAL_ERROR", "Search failed", 500);
    }
  })
);

// ─── Helpers ────────────────────────────────────────────

function buildResult(
  principal: {
    id: string;
    canonicalName: string;
    state: string | null;
    reports: { eventType: string; eventDate: Date }[];
  },
  confidence: number,
  tier: "deterministic" | "strong" | "fuzzy"
): PrincipalSearchResult {
  return {
    principalId: principal.id,
    canonicalName: principal.canonicalName,
    state: principal.state,
    matchConfidence: confidence,
    matchTier: tier,
    summary: buildSummary(principal.reports),
  };
}

function buildSummary(
  reports: { eventType: string; eventDate: Date }[]
): PrincipalSearchResult["summary"] {
  return {
    totalReports: reports.length,
    paidClaimCount: reports.filter((r) => r.eventType === "paid_claim").length,
    defaultCount: reports.filter(
      (r) => r.eventType === "formal_default_takeover"
    ).length,
    mostRecentEventDate: reports.length
      ? reports
          .map((r) => r.eventDate)
          .sort((a, b) => b.getTime() - a.getTime())[0]
          .toISOString()
          .split("T")[0]
      : null,
  };
}
