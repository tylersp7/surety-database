import { NextRequest, NextResponse } from "next/server";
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
  REPORT_DISPLAY_WINDOW_YEARS,
} from "@surety/shared";
import type { PrincipalSearchResult } from "@surety/shared";
import { logAudit } from "@/lib/audit";
import { checkRateLimit, rateLimitHeaders } from "@/lib/rate-limit";
import { createLogger } from "@/lib/logger";
import { getCachedSearch, setCachedSearch } from "@/lib/search-cache";

/** Reports older than 7 years are excluded from search summaries */
const displayWindowCutoff = () => {
  const d = new Date();
  d.setFullYear(d.getFullYear() - REPORT_DISPLAY_WINDOW_YEARS);
  return d;
};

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
    // Rate limit by org, plan-based
    const org = await prisma.organization.findUnique({
      where: { id: user.orgId },
      select: { subscriptionPlan: true },
    });
    const rl = await checkRateLimit("search", user.orgId, org?.subscriptionPlan ?? null);
    if (!rl.success) {
      return NextResponse.json(
        { error: { code: "RATE_LIMITED", message: "Search rate limit exceeded. Try again later." } },
        { status: 429, headers: rateLimitHeaders(rl) }
      );
    }

    try {
      const data = await parseBody(req, SearchPrincipalsSchema);

      // Check cache first
      const cacheParams = { query: data.query, state: data.state, licenseNumber: data.licenseNumber, pageSize: data.pageSize };
      type SearchResponse = { results: PrincipalSearchResult[]; total: number; warnings: string[] };
      const cached = await getCachedSearch<SearchResponse>(user.orgId, cacheParams);
      if (cached) {
        logAudit(user, "search", req, {
          query: data.query,
          state: data.state,
          licenseNumber: data.licenseNumber,
          resultCount: cached.total,
          cached: true,
        });
        return apiSuccess(cached);
      }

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
                  where: {
                    status: { in: ["published", "amended"] },
                    eventDate: { gte: displayWindowCutoff() },
                  },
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
            where: {
              status: { in: ["published", "amended"] },
              eventDate: { gte: displayWindowCutoff() },
            },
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
      // Collect fuzzy matches from both principal names and aliases,
      // then batch-load report summaries in a single query.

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

      // Track fuzzy principal data keyed by ID for deferred result building
      interface FuzzyCandidate {
        principalId: string;
        canonicalName: string;
        state: string | null;
        score: number;
      }
      const fuzzyCandidates: FuzzyCandidate[] = [];

      for (const row of fuzzyResults) {
        if (seenIds.has(row.id)) continue;
        seenIds.add(row.id);

        let score = row.sim;
        if (data.state && row.state === data.state) {
          score = Math.min(score + MATCH_STATE_BOOST, MATCH_SCORE_CAP);
        }

        fuzzyCandidates.push({
          principalId: row.id,
          canonicalName: row.canonical_name,
          state: row.state,
          score,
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

      // Collect alias principal IDs that haven't been seen yet
      const unseenAliasPrincipalIds: string[] = [];
      const aliasScoreMap = new Map<string, number>();

      for (const row of aliasResults) {
        if (seenIds.has(row.principal_id)) continue;
        seenIds.add(row.principal_id);
        unseenAliasPrincipalIds.push(row.principal_id);
        aliasScoreMap.set(row.principal_id, row.sim);
      }

      // Batch-load principal records for alias matches (instead of N individual findUnique calls)
      if (unseenAliasPrincipalIds.length > 0) {
        const aliasPrincipals = await prisma.principal.findMany({
          where: { id: { in: unseenAliasPrincipalIds } },
          select: {
            id: true,
            canonicalName: true,
            state: true,
          },
        });

        for (const principal of aliasPrincipals) {
          let score = aliasScoreMap.get(principal.id) ?? MATCH_THRESHOLD_FUZZY_MIN;
          if (data.state && principal.state === data.state) {
            score = Math.min(score + MATCH_STATE_BOOST, MATCH_SCORE_CAP);
          }

          fuzzyCandidates.push({
            principalId: principal.id,
            canonicalName: principal.canonicalName,
            state: principal.state,
            score,
          });
        }
      }

      // Batch-load report summaries for ALL fuzzy candidates in a single query
      if (fuzzyCandidates.length > 0) {
        const fuzzyPrincipalIds = fuzzyCandidates.map((c) => c.principalId);

        const reportAggregations = await prisma.$queryRaw<
          Array<{
            principal_id: string;
            event_type: string;
            count: number;
            max_date: Date | null;
          }>
        >`
          SELECT principal_id, event_type, COUNT(*)::int AS count, MAX(event_date) AS max_date
          FROM reports
          WHERE principal_id = ANY(${fuzzyPrincipalIds}::uuid[])
            AND status IN ('published', 'amended')
            AND event_date >= ${displayWindowCutoff()}
          GROUP BY principal_id, event_type
        `;

        // Index aggregation results by principal_id
        const summaryMap = buildSummaryMap(reportAggregations);

        for (const candidate of fuzzyCandidates) {
          results.push({
            principalId: candidate.principalId,
            canonicalName: candidate.canonicalName,
            state: candidate.state,
            matchConfidence: Math.round(candidate.score * 100) / 100,
            matchTier: "fuzzy",
            summary: summaryMap.get(candidate.principalId) ?? emptySummary(),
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

      const responseData = {
        results: paginated,
        total: results.length,
        warnings:
          results.length > 0
            ? [
                "Results may include similar names. Confirm license number when available.",
              ]
            : [],
      };

      // Cache results for subsequent identical queries
      setCachedSearch(user.orgId, cacheParams, responseData);

      return apiSuccess(responseData);
    } catch (err) {
      if (err instanceof Error && err.name === "ZodError") {
        return apiError("VALIDATION_ERROR", "Invalid request body", 400, err);
      }
      const log = createLogger("search/principals", req);
      log.error("Search failed", err);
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

/** Return an empty summary for principals with no published/amended reports. */
function emptySummary(): PrincipalSearchResult["summary"] {
  return {
    totalReports: 0,
    paidClaimCount: 0,
    defaultCount: 0,
    mostRecentEventDate: null,
  };
}

/**
 * Build a Map of principal_id → summary from a batch aggregation query result.
 *
 * Each row contains: { principal_id, event_type, count, max_date }
 * We fold these into per-principal summaries.
 */
function buildSummaryMap(
  rows: Array<{
    principal_id: string;
    event_type: string;
    count: number;
    max_date: Date | null;
  }>
): Map<string, PrincipalSearchResult["summary"]> {
  const map = new Map<
    string,
    {
      totalReports: number;
      paidClaimCount: number;
      defaultCount: number;
      maxDate: Date | null;
    }
  >();

  for (const row of rows) {
    let entry = map.get(row.principal_id);
    if (!entry) {
      entry = { totalReports: 0, paidClaimCount: 0, defaultCount: 0, maxDate: null };
      map.set(row.principal_id, entry);
    }

    entry.totalReports += row.count;

    if (row.event_type === "paid_claim") {
      entry.paidClaimCount += row.count;
    } else if (row.event_type === "formal_default_takeover") {
      entry.defaultCount += row.count;
    }

    if (row.max_date) {
      if (!entry.maxDate || row.max_date.getTime() > entry.maxDate.getTime()) {
        entry.maxDate = row.max_date;
      }
    }
  }

  // Convert to the final summary shape
  const result = new Map<string, PrincipalSearchResult["summary"]>();
  for (const [id, entry] of map) {
    result.set(id, {
      totalReports: entry.totalReports,
      paidClaimCount: entry.paidClaimCount,
      defaultCount: entry.defaultCount,
      mostRecentEventDate: entry.maxDate
        ? entry.maxDate.toISOString().split("T")[0]
        : null,
    });
  }

  return result;
}
