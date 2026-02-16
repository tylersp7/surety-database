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
  normalizePhoneNumber,
  normalizeFein,
  MATCH_THRESHOLD_DETERMINISTIC,
  MATCH_THRESHOLD_FEIN,
  MATCH_THRESHOLD_STRONG,
  MATCH_THRESHOLD_FUZZY_MIN,
  MATCH_STATE_BOOST,
  MATCH_CROSS_SIGNAL_BOOST,
  MATCH_SCORE_CAP,
  REPORT_DISPLAY_WINDOW_YEARS,
} from "@surety/shared";
import type { PrincipalSearchResult } from "@surety/shared";
import { logAudit } from "@/lib/audit";
import { checkRateLimit, rateLimitHeaders } from "@/lib/rate-limit";
import { createLogger } from "@/lib/logger";
import { getCachedSearch, setCachedSearch } from "@/lib/search-cache";
import { hashSsnLastFour, isSsnEnabled } from "@/lib/ssn";

/** Reports older than 7 years are excluded from search summaries */
const displayWindowCutoff = () => {
  const d = new Date();
  d.setFullYear(d.getFullYear() - REPORT_DISPLAY_WINDOW_YEARS);
  return d;
};

/**
 * Candidate accumulator — tracks each principal found via any signal,
 * plus which signals matched (for cross-signal boosting).
 */
interface SearchCandidate {
  principalId: string;
  canonicalName: string;
  state: string | null;
  baseScore: number;
  baseTier: "deterministic" | "strong" | "fuzzy";
  signals: Set<string>; // "ssn", "fein", "name", "license", "associate", "spouse", "phone"
}

/**
 * POST /api/v1/search/principals — Multi-signal search with evasion detection.
 *
 * Each search criterion independently generates candidates. Results are
 * unioned and scored by base match quality + cross-signal boosting.
 *
 * Signals:
 * - Tier 0 (deterministic): SSN last-four hash → score 1.00
 * - Tier 1 (deterministic): License number → score 1.00
 * - Tier 1b (strong): FEIN match → score 0.95
 * - Tier 2 (strong): Exact normalized name + state → score 0.92
 * - Tier 3 (fuzzy): pg_trgm similarity on name, aliases, spouse, associates
 * - Tier 3 includes phonetic matching via Soundex/Metaphone
 *
 * Cross-signal boost: +0.05 per additional matching signal (capped at 0.99)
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
      const cacheParams = {
        query: data.query,
        state: data.state,
        licenseNumber: data.licenseNumber,
        ssnLastFour: data.ssnLastFour ? "****" : undefined, // Don't cache raw SSN
        fein: data.fein,
        dateOfBirth: data.dateOfBirth,
        phoneNumber: data.phoneNumber,
        pageSize: data.pageSize,
      };
      type SearchResponse = { results: PrincipalSearchResult[]; total: number; warnings: string[] };
      const cached = await getCachedSearch<SearchResponse>(user.orgId, cacheParams);
      if (cached) {
        logAudit(user, "search", req, {
          query: data.query,
          state: data.state,
          resultCount: cached.total,
          cached: true,
          signals: Object.keys(data).filter((k) => data[k as keyof typeof data] !== undefined),
        });
        return apiSuccess(cached);
      }

      const nameNormalized = normalizePrincipalName(data.query);
      const candidates = new Map<string, SearchCandidate>();

      // Helper to add or update a candidate
      function addCandidate(
        principalId: string,
        canonicalName: string,
        state: string | null,
        score: number,
        tier: "deterministic" | "strong" | "fuzzy",
        signal: string
      ) {
        const existing = candidates.get(principalId);
        if (existing) {
          existing.signals.add(signal);
          // Keep the highest base score
          if (score > existing.baseScore) {
            existing.baseScore = score;
            existing.baseTier = tier;
          }
        } else {
          candidates.set(principalId, {
            principalId,
            canonicalName,
            state,
            baseScore: score,
            baseTier: tier,
            signals: new Set([signal]),
          });
        }
      }

      // ─── Tier 0: SSN Last Four Hash (deterministic) ───
      if (data.ssnLastFour && isSsnEnabled()) {
        const ssnHash = hashSsnLastFour(data.ssnLastFour);

        // Search principals
        const ssnMatches = await prisma.principal.findMany({
          where: { ssnLastFourHash: ssnHash },
          select: { id: true, canonicalName: true, state: true },
        });
        for (const m of ssnMatches) {
          addCandidate(m.id, m.canonicalName, m.state, MATCH_THRESHOLD_DETERMINISTIC, "deterministic", "ssn");
        }

        // Also search associates
        const assocSsnMatches = await prisma.principalAssociate.findMany({
          where: { ssnLastFourHash: ssnHash },
          select: { principal: { select: { id: true, canonicalName: true, state: true } } },
        });
        for (const m of assocSsnMatches) {
          addCandidate(m.principal.id, m.principal.canonicalName, m.principal.state, MATCH_THRESHOLD_STRONG, "strong", "ssn_associate");
        }
      }

      // ─── Tier 1: License Number (deterministic) ───
      if (data.licenseNumber) {
        const normalized = normalizeLicenseNumber(data.licenseNumber);
        const identifierMatches = await prisma.principalIdentifier.findMany({
          where: {
            idType: "contractor_license",
            idValue: normalized,
            ...(data.state ? { idState: data.state } : {}),
          },
          select: { principal: { select: { id: true, canonicalName: true, state: true } } },
        });
        for (const m of identifierMatches) {
          addCandidate(m.principal.id, m.principal.canonicalName, m.principal.state, MATCH_THRESHOLD_DETERMINISTIC, "deterministic", "license");
        }
      }

      // ─── Tier 1b: FEIN Match (strong) ───
      if (data.fein) {
        const feinNormalized = normalizeFein(data.fein);
        const feinMatches = await prisma.principal.findMany({
          where: { fein: feinNormalized },
          select: { id: true, canonicalName: true, state: true },
        });
        for (const m of feinMatches) {
          addCandidate(m.id, m.canonicalName, m.state, MATCH_THRESHOLD_FEIN, "strong", "fein");
        }
      }

      // ─── Tier 1c: Phone Number Match (strong) ───
      if (data.phoneNumber) {
        const phoneNormalized = normalizePhoneNumber(data.phoneNumber);
        if (phoneNormalized.length >= 7) {
          const phoneMatches = await prisma.principal.findMany({
            where: { phoneNumber: phoneNormalized },
            select: { id: true, canonicalName: true, state: true },
          });
          for (const m of phoneMatches) {
            addCandidate(m.id, m.canonicalName, m.state, MATCH_THRESHOLD_STRONG, "strong", "phone");
          }
        }
      }

      // ─── Tier 2: Exact Normalized Name + State (strong) ───
      const exactMatches = await prisma.principal.findMany({
        where: {
          nameNormalized,
          ...(data.state ? { state: data.state } : {}),
        },
        select: { id: true, canonicalName: true, state: true },
      });
      for (const m of exactMatches) {
        addCandidate(m.id, m.canonicalName, m.state, MATCH_THRESHOLD_STRONG, "strong", "name_exact");
      }

      // ─── Tier 3: Fuzzy Name (pg_trgm + Soundex) ───
      const fuzzyNameResults = await prisma.$queryRaw<
        Array<{
          id: string;
          canonical_name: string;
          state: string | null;
          sim: number;
        }>
      >`
        SELECT p.id, p.canonical_name, p.state,
               GREATEST(
                 similarity(p.name_normalized, ${nameNormalized}),
                 CASE WHEN soundex(p.name_normalized) = soundex(${nameNormalized}) THEN 0.65 ELSE 0 END
               ) AS sim
        FROM principals p
        WHERE similarity(p.name_normalized, ${nameNormalized}) >= ${MATCH_THRESHOLD_FUZZY_MIN}
           OR soundex(p.name_normalized) = soundex(${nameNormalized})
        ORDER BY sim DESC
        LIMIT 30
      `;

      for (const row of fuzzyNameResults) {
        if (row.sim < MATCH_THRESHOLD_FUZZY_MIN) continue;
        let score = row.sim;
        if (data.state && row.state === data.state) {
          score = Math.min(score + MATCH_STATE_BOOST, MATCH_SCORE_CAP);
        }
        addCandidate(row.id, row.canonical_name, row.state, score, "fuzzy", "name_fuzzy");
      }

      // ─── Tier 3b: Fuzzy Alias Match ───
      const aliasResults = await prisma.$queryRaw<
        Array<{
          principal_id: string;
          sim: number;
        }>
      >`
        SELECT a.principal_id,
               similarity(a.alias_normalized, ${nameNormalized}) AS sim
        FROM principal_aliases a
        WHERE similarity(a.alias_normalized, ${nameNormalized}) >= ${MATCH_THRESHOLD_FUZZY_MIN}
        ORDER BY sim DESC
        LIMIT 15
      `;

      // Batch-load principal records for alias matches
      const aliasIdsToLoad: string[] = [];
      const aliasScoreMap = new Map<string, number>();
      for (const row of aliasResults) {
        if (!candidates.has(row.principal_id)) {
          aliasIdsToLoad.push(row.principal_id);
        }
        aliasScoreMap.set(row.principal_id, row.sim);
      }

      if (aliasIdsToLoad.length > 0) {
        const aliasPrincipals = await prisma.principal.findMany({
          where: { id: { in: aliasIdsToLoad } },
          select: { id: true, canonicalName: true, state: true },
        });
        for (const p of aliasPrincipals) {
          let score = aliasScoreMap.get(p.id) ?? MATCH_THRESHOLD_FUZZY_MIN;
          if (data.state && p.state === data.state) {
            score = Math.min(score + MATCH_STATE_BOOST, MATCH_SCORE_CAP);
          }
          addCandidate(p.id, p.canonicalName, p.state, score, "fuzzy", "alias");
        }
      }
      // Also update existing candidates with alias signal
      for (const row of aliasResults) {
        const c = candidates.get(row.principal_id);
        if (c) c.signals.add("alias");
      }

      // ─── Tier 3c: Spouse Name Fuzzy Match ───
      const spouseResults = await prisma.$queryRaw<
        Array<{
          id: string;
          canonical_name: string;
          state: string | null;
          sim: number;
        }>
      >`
        SELECT p.id, p.canonical_name, p.state,
               similarity(p.spouse_name_normalized, ${nameNormalized}) AS sim
        FROM principals p
        WHERE p.spouse_name_normalized IS NOT NULL
          AND similarity(p.spouse_name_normalized, ${nameNormalized}) >= ${MATCH_THRESHOLD_FUZZY_MIN}
        ORDER BY sim DESC
        LIMIT 10
      `;

      for (const row of spouseResults) {
        let score = Math.min(row.sim, 0.85); // Cap spouse matches slightly lower
        if (data.state && row.state === data.state) {
          score = Math.min(score + MATCH_STATE_BOOST, MATCH_SCORE_CAP);
        }
        addCandidate(row.id, row.canonical_name, row.state, score, "fuzzy", "spouse");
      }

      // ─── Tier 3d: Associate Name Fuzzy Match ───
      const assocNameResults = await prisma.$queryRaw<
        Array<{
          principal_id: string;
          sim: number;
        }>
      >`
        SELECT a.principal_id,
               GREATEST(
                 similarity(a.name_normalized, ${nameNormalized}),
                 CASE WHEN soundex(a.name_normalized) = soundex(${nameNormalized}) THEN 0.60 ELSE 0 END
               ) AS sim
        FROM principal_associates a
        WHERE similarity(a.name_normalized, ${nameNormalized}) >= ${MATCH_THRESHOLD_FUZZY_MIN}
           OR soundex(a.name_normalized) = soundex(${nameNormalized})
        ORDER BY sim DESC
        LIMIT 15
      `;

      const assocIdsToLoad: string[] = [];
      const assocScoreMap = new Map<string, number>();
      for (const row of assocNameResults) {
        if (row.sim < MATCH_THRESHOLD_FUZZY_MIN) continue;
        if (!candidates.has(row.principal_id)) {
          assocIdsToLoad.push(row.principal_id);
        }
        assocScoreMap.set(row.principal_id, row.sim);
      }

      if (assocIdsToLoad.length > 0) {
        const assocPrincipals = await prisma.principal.findMany({
          where: { id: { in: assocIdsToLoad } },
          select: { id: true, canonicalName: true, state: true },
        });
        for (const p of assocPrincipals) {
          let score = Math.min(assocScoreMap.get(p.id) ?? MATCH_THRESHOLD_FUZZY_MIN, 0.85);
          if (data.state && p.state === data.state) {
            score = Math.min(score + MATCH_STATE_BOOST, MATCH_SCORE_CAP);
          }
          addCandidate(p.id, p.canonicalName, p.state, score, "fuzzy", "associate");
        }
      }
      for (const row of assocNameResults) {
        if (row.sim < MATCH_THRESHOLD_FUZZY_MIN) continue;
        const c = candidates.get(row.principal_id);
        if (c) c.signals.add("associate");
      }

      // ─── Tier 4: Address Matching ───
      // Match on city+state+zip combination for cross-entity detection
      if (candidates.size > 0) {
        // Check if any current candidates have address data we can use to find related entities
        const candidateIds = Array.from(candidates.keys());
        const addressPrincipals = await prisma.principal.findMany({
          where: {
            id: { in: candidateIds },
            city: { not: null },
            addressState: { not: null },
          },
          select: { city: true, addressState: true, zip: true },
        });

        if (addressPrincipals.length > 0) {
          // Build unique address combos from matched principals
          const addressCombos = [...new Set(
            addressPrincipals
              .filter((p) => p.city && p.addressState)
              .map((p) => `${p.city?.toLowerCase()}|${p.addressState}|${p.zip ?? ""}`)
          )];

          if (addressCombos.length > 0) {
            for (const combo of addressCombos.slice(0, 5)) {
              const [city, addrState, zip] = combo.split("|");
              const addressMatches = await prisma.principal.findMany({
                where: {
                  city: { equals: city, mode: "insensitive" },
                  addressState: addrState,
                  ...(zip ? { zip } : {}),
                  id: { notIn: candidateIds },
                },
                select: { id: true, canonicalName: true, state: true },
                take: 5,
              });

              for (const m of addressMatches) {
                addCandidate(m.id, m.canonicalName, m.state, MATCH_THRESHOLD_FUZZY_MIN, "fuzzy", "address");
              }
            }
          }
        }
      }

      // ─── Cross-Signal Boosting ───
      // Each additional matching signal beyond the first adds a confidence boost
      for (const candidate of candidates.values()) {
        const extraSignals = candidate.signals.size - 1;
        if (extraSignals > 0) {
          candidate.baseScore = Math.min(
            candidate.baseScore + extraSignals * MATCH_CROSS_SIGNAL_BOOST,
            MATCH_SCORE_CAP
          );
        }
      }

      // ─── Associate Network Detection (2-hop) ───
      // For each directly matched principal, look up their associates and check
      // if any of those associates also exist as principals in the database.
      // This surfaces related entities that share business relationships.
      if (candidates.size > 0 && candidates.size <= 50) {
        const directPrincipalIds = Array.from(candidates.keys());

        // Hop 1: Get associates of matched principals
        const associatesOfMatched = await prisma.$queryRaw<
          Array<{
            name_normalized: string;
            relationship: string;
            principal_id: string;
          }>
        >`
          SELECT DISTINCT a.name_normalized, a.relationship, a.principal_id
          FROM principal_associates a
          WHERE a.principal_id = ANY(${directPrincipalIds}::uuid[])
        `;

        if (associatesOfMatched.length > 0) {
          const assocNames = [...new Set(associatesOfMatched.map((a) => a.name_normalized))];

          // Hop 2: Find principals whose normalized name matches an associate name,
          // excluding principals we already have as candidates
          const networkPrincipals = await prisma.$queryRaw<
            Array<{
              id: string;
              canonical_name: string;
              state: string | null;
            }>
          >`
            SELECT p.id, p.canonical_name, p.state
            FROM principals p
            WHERE p.name_normalized = ANY(${assocNames})
              AND p.id != ALL(${directPrincipalIds}::uuid[])
            LIMIT 10
          `;

          for (const p of networkPrincipals) {
            addCandidate(
              p.id,
              p.canonical_name,
              p.state,
              MATCH_THRESHOLD_FUZZY_MIN,
              "fuzzy",
              "network_associate"
            );
          }
        }
      }

      // ─── Batch-Load Report Summaries + FEIN Validation ───
      const allPrincipalIds = Array.from(candidates.keys());
      const summaryMap = new Map<string, PrincipalSearchResult["summary"]>();
      const feinValidationMap = new Map<
        string,
        { isValid: boolean | null; provider: string | null; validatedAt: string }
      >();

      if (allPrincipalIds.length > 0) {
        const [reportAggregations, feinValidations] = await Promise.all([
          prisma.$queryRaw<
            Array<{
              principal_id: string;
              event_type: string;
              count: number;
              max_date: Date | null;
            }>
          >`
            SELECT principal_id, event_type, COUNT(*)::int AS count, MAX(event_date) AS max_date
            FROM reports
            WHERE principal_id = ANY(${allPrincipalIds}::uuid[])
              AND status IN ('published', 'amended')
              AND event_date >= ${displayWindowCutoff()}
            GROUP BY principal_id, event_type
          `,
          prisma.principal.findMany({
            where: {
              id: { in: allPrincipalIds },
              feinValidatedAt: { not: null },
            },
            select: {
              id: true,
              feinIsValid: true,
              feinValidProvider: true,
              feinValidatedAt: true,
            },
          }),
        ]);

        for (const row of reportAggregations) {
          let entry = summaryMap.get(row.principal_id);
          if (!entry) {
            entry = { totalReports: 0, paidClaimCount: 0, defaultCount: 0, mostRecentEventDate: null };
            summaryMap.set(row.principal_id, entry);
          }
          entry.totalReports += row.count;
          if (row.event_type === "paid_claim") entry.paidClaimCount += row.count;
          if (row.event_type === "formal_default_takeover") entry.defaultCount += row.count;
          if (row.max_date) {
            const dateStr = row.max_date.toISOString().split("T")[0];
            if (!entry.mostRecentEventDate || dateStr > entry.mostRecentEventDate) {
              entry.mostRecentEventDate = dateStr;
            }
          }
        }

        for (const fv of feinValidations) {
          if (fv.feinValidatedAt) {
            feinValidationMap.set(fv.id, {
              isValid: fv.feinIsValid,
              provider: fv.feinValidProvider,
              validatedAt: fv.feinValidatedAt.toISOString(),
            });
          }
        }
      }

      // ─── Build Results ───
      const results: PrincipalSearchResult[] = Array.from(candidates.values()).map((c) => ({
        principalId: c.principalId,
        canonicalName: c.canonicalName,
        state: c.state,
        matchConfidence: Math.round(c.baseScore * 100) / 100,
        matchTier: c.baseTier,
        matchSignals: Array.from(c.signals),
        summary: summaryMap.get(c.principalId) ?? {
          totalReports: 0,
          paidClaimCount: 0,
          defaultCount: 0,
          mostRecentEventDate: null,
        },
        feinValidation: feinValidationMap.get(c.principalId) ?? null,
      }));

      // Sort by confidence desc, paginate
      results.sort((a, b) => b.matchConfidence - a.matchConfidence);
      const paginated = results.slice(0, data.pageSize);

      // Audit log
      logAudit(user, "search", req, {
        query: data.query,
        state: data.state,
        licenseNumber: data.licenseNumber,
        ssnSearched: !!data.ssnLastFour,
        fein: data.fein,
        resultCount: results.length,
        signals: Array.from(new Set(results.flatMap((r) => r.matchSignals ?? []))),
      });

      const warnings: string[] = [];
      if (results.length > 0) {
        warnings.push(
          "Results may include similar names, associated individuals, or related entities. Confirm with license number or SSN when available."
        );
      }
      if (data.ssnLastFour && !isSsnEnabled()) {
        warnings.push("SSN search is not available — encryption keys not configured.");
      }

      const responseData = {
        results: paginated,
        total: results.length,
        warnings,
      };

      // Cache results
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
