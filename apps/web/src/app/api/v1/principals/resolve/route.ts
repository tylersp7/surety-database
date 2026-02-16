import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { withAuth, withVerifiedOrg, apiSuccess, apiError, parseBody } from "@/lib/api";
import {
  ResolvePrincipalSchema,
  normalizePrincipalName,
  normalizeLicenseNumber,
  MATCH_THRESHOLD_STRONG,
  MATCH_THRESHOLD_FUZZY_MIN,
  MATCH_STATE_BOOST,
  MATCH_SCORE_CAP,
} from "@surety/shared";
import type { PrincipalSearchResult } from "@surety/shared";
import { createLogger } from "@/lib/logger";

/**
 * POST /api/v1/principals/resolve
 *
 * Find best matching principal or return candidates for disambiguation.
 * Used during report creation to link to an existing principal or create new.
 */
export const POST = withAuth(
  withVerifiedOrg(async (req, { user }) => {
    try {
      const data = await parseBody(req, ResolvePrincipalSchema);
      const nameNormalized = normalizePrincipalName(data.canonicalName);
      const candidates: PrincipalSearchResult[] = [];

      // Tier 1: Deterministic — exact license number match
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
          candidates.push(buildResult(match.principal, 1.0, "deterministic"));
        }
      }

      // Tier 2: Strong — exact normalized name + state
      if (candidates.length === 0) {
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
          candidates.push(buildResult(match, MATCH_THRESHOLD_STRONG, "strong"));
        }
      }

      // Tier 3: Fuzzy — pg_trgm similarity
      if (candidates.length === 0) {
        const fuzzyResults = await prisma.$queryRaw<
          Array<{
            id: string;
            canonical_name: string;
            name_normalized: string;
            state: string | null;
            principal_type: string;
            similarity: number;
          }>
        >`
          SELECT p.id, p.canonical_name, p.name_normalized, p.state, p.principal_type,
                 similarity(p.name_normalized, ${nameNormalized}) AS similarity
          FROM principals p
          WHERE similarity(p.name_normalized, ${nameNormalized}) >= ${MATCH_THRESHOLD_FUZZY_MIN}
          ORDER BY similarity DESC
          LIMIT 10
        `;

        for (const row of fuzzyResults) {
          let score = row.similarity;
          if (data.state && row.state === data.state) {
            score = Math.min(score + MATCH_STATE_BOOST, MATCH_SCORE_CAP);
          }

          // Fetch report summaries for each fuzzy match
          const reports = await prisma.report.findMany({
            where: {
              principalId: row.id,
              status: { in: ["published", "amended"] },
            },
            select: { eventType: true, eventDate: true },
          });

          candidates.push({
            principalId: row.id,
            canonicalName: row.canonical_name,
            state: row.state,
            matchConfidence: Math.round(score * 100) / 100,
            matchTier: "fuzzy",
            summary: buildSummary(reports),
          });
        }
      }

      return apiSuccess({
        candidates,
        normalized: nameNormalized,
      });
    } catch (err) {
      if (err instanceof Error && err.name === "ZodError") {
        return apiError("VALIDATION_ERROR", "Invalid request body", 400, err);
      }
      createLogger("principals/resolve", req).error("Failed to resolve principal", err instanceof Error ? err : undefined);
      return apiError("INTERNAL_ERROR", "Failed to resolve principal", 500);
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
