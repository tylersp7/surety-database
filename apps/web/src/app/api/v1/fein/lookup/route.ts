import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import {
  withAuth,
  withVerifiedOrg,
  withActiveSubscription,
  apiSuccess,
  apiError,
  parseBody,
} from "@/lib/api";
import {
  FeinLookupSchema,
  normalizeFein,
  REPORT_DISPLAY_WINDOW_YEARS,
} from "@surety/shared";
import { logAudit } from "@/lib/audit";
import { checkRateLimit, rateLimitHeaders } from "@/lib/rate-limit";
import { createLogger } from "@/lib/logger";
import { validateFein, getFeinProvider } from "@/lib/fein-provider";

/** Reports older than 7 years are excluded */
const displayWindowCutoff = () => {
  const d = new Date();
  d.setFullYear(d.getFullYear() - REPORT_DISPLAY_WINDOW_YEARS);
  return d;
};

/**
 * POST /api/v1/fein/lookup — Dedicated FEIN lookup with optional external validation.
 *
 * Returns all principals sharing the given FEIN, report summaries per principal,
 * and optionally validates the FEIN against an external provider.
 */
export const POST = withAuth(
  withVerifiedOrg(
    withActiveSubscription(async (req: NextRequest, { user }) => {
      const log = createLogger("fein/lookup", req);

      // Rate limit by org
      const org = await prisma.organization.findUnique({
        where: { id: user.orgId },
        select: { subscriptionPlan: true },
      });
      const rl = await checkRateLimit("fein_lookup", user.orgId, org?.subscriptionPlan ?? null);
      if (!rl.success) {
        return NextResponse.json(
          { error: { code: "RATE_LIMITED", message: "FEIN lookup rate limit exceeded. Try again later." } },
          { status: 429, headers: rateLimitHeaders(rl) }
        );
      }

      try {
        const data = await parseBody(req, FeinLookupSchema);
        const feinNormalized = normalizeFein(data.fein);

        // ─── Internal Lookup ───
        const principals = await prisma.principal.findMany({
          where: { fein: feinNormalized },
          select: {
            id: true,
            canonicalName: true,
            state: true,
            feinValidatedAt: true,
            feinIsValid: true,
            feinValidProvider: true,
          },
        });

        // Batch-load report summaries for matched principals
        const principalIds = principals.map((p) => p.id);
        const reportSummaryMap = new Map<
          string,
          { totalReports: number; paidClaimCount: number; defaultCount: number; mostRecentEventDate: string | null }
        >();

        if (principalIds.length > 0) {
          const reportAggs = await prisma.$queryRaw<
            Array<{
              principal_id: string;
              event_type: string;
              count: number;
              max_date: Date | null;
            }>
          >`
            SELECT principal_id, event_type, COUNT(*)::int AS count, MAX(event_date) AS max_date
            FROM reports
            WHERE principal_id = ANY(${principalIds}::uuid[])
              AND status IN ('published', 'amended')
              AND event_date >= ${displayWindowCutoff()}
            GROUP BY principal_id, event_type
          `;

          for (const row of reportAggs) {
            let entry = reportSummaryMap.get(row.principal_id);
            if (!entry) {
              entry = { totalReports: 0, paidClaimCount: 0, defaultCount: 0, mostRecentEventDate: null };
              reportSummaryMap.set(row.principal_id, entry);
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
        }

        const principalResults = principals.map((p) => ({
          id: p.id,
          canonicalName: p.canonicalName,
          state: p.state,
          reportSummary: reportSummaryMap.get(p.id) ?? {
            totalReports: 0,
            paidClaimCount: 0,
            defaultCount: 0,
            mostRecentEventDate: null,
          },
          feinValidation: p.feinValidatedAt
            ? {
                isValid: p.feinIsValid,
                provider: p.feinValidProvider,
                validatedAt: p.feinValidatedAt.toISOString(),
              }
            : null,
        }));

        // ─── External Validation ───
        let validation: {
          isValid: boolean;
          provider: string;
          validatedAt: string;
        } | null = null;

        let enrichment: {
          businessName: string | null;
          address: { street?: string; city?: string; state?: string; zip?: string } | null;
          officers: { name: string; title?: string }[] | null;
        } | null = null;

        if (data.validateExternal || data.enrichData) {
          const provider = getFeinProvider();
          if (provider) {
            const result = await validateFein(feinNormalized);
            if (result) {
              validation = {
                isValid: result.isValid,
                provider: result.provider,
                validatedAt: new Date().toISOString(),
              };

              // Update matched principals with validation status
              if (principalIds.length > 0) {
                await prisma.principal.updateMany({
                  where: { fein: feinNormalized },
                  data: {
                    feinValidatedAt: new Date(),
                    feinIsValid: result.isValid,
                    feinValidProvider: result.provider,
                  },
                });
              }

              if (data.enrichData) {
                enrichment = {
                  businessName: result.businessName ?? null,
                  address: result.address ?? null,
                  officers: result.officers ?? null,
                };
              }
            }
          }
        }

        // Audit log
        logAudit(user, "fein_lookup", req, {
          fein: feinNormalized,
          resultCount: principals.length,
          validated: !!validation,
          enriched: !!enrichment,
        });

        log.info("FEIN lookup completed", {
          fein: feinNormalized,
          resultCount: principals.length,
          validated: !!validation,
        });

        return apiSuccess({
          fein: feinNormalized,
          principals: principalResults,
          validation,
          enrichment,
        });
      } catch (err) {
        if (err instanceof Error && err.name === "ZodError") {
          return apiError("VALIDATION_ERROR", "Invalid request body", 400, err);
        }
        log.error("FEIN lookup failed", err instanceof Error ? err : undefined);
        return apiError("INTERNAL_ERROR", "FEIN lookup failed", 500);
      }
    })
  )
);
