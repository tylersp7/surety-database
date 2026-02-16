import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { withAuth, withVerifiedOrg, apiSuccess, apiError } from "@/lib/api";
import { REPORT_DISPLAY_WINDOW_YEARS } from "@surety/shared";
import { logAudit } from "@/lib/audit";
import { serializeReport } from "@/lib/serialize";
import { decryptSsnLastFour, isSsnEnabled } from "@/lib/ssn";

/** Reports older than 7 years are excluded from public-facing views */
const displayWindowCutoff = () => {
  const d = new Date();
  d.setFullYear(d.getFullYear() - REPORT_DISPLAY_WINDOW_YEARS);
  return d;
};

/**
 * GET /api/v1/principals/:principalId — Principal detail with identifiers and aliases.
 */
export const GET = withAuth(
  withVerifiedOrg(async (req, { user, params }) => {
    const { principalId } = await params;

    const principal = await prisma.principal.findUnique({
      where: { id: principalId },
      include: {
        identifiers: true,
        aliases: true,
        reports: {
          where: {
            status: { in: ["published", "amended"] },
            eventDate: { gte: displayWindowCutoff() },
          },
          orderBy: { eventDate: "desc" },
          select: {
            id: true,
            bondType: true,
            eventType: true,
            jurisdictionState: true,
            eventDate: true,
            bondAmountCents: true,
            claimPaidCents: true,
            status: true,
            publishedAt: true,
          },
        },
      },
    });

    if (!principal) {
      return apiError("NOT_FOUND", "Principal not found", 404);
    }

    logAudit(user, "view_principal", req, { principalId });

    // Strip encrypted/hashed SSN fields — never send ciphertext to client
    const { ssnLastFourEnc, ssnLastFourHash, ...safePrincipal } = principal;

    // Decrypt SSN for display (only when encryption keys are configured)
    let ssnLastFour: string | null = null;
    if (ssnLastFourEnc && isSsnEnabled()) {
      try {
        ssnLastFour = decryptSsnLastFour(ssnLastFourEnc);
      } catch {
        ssnLastFour = null;
      }
    }

    // FEIN History Linking — find other principals sharing the same FEIN
    let linkedEntities: {
      id: string;
      canonicalName: string;
      state: string | null;
      createdAt: Date;
    }[] = [];

    if (principal.fein) {
      linkedEntities = await prisma.principal.findMany({
        where: {
          fein: principal.fein,
          id: { not: principalId },
        },
        select: {
          id: true,
          canonicalName: true,
          state: true,
          createdAt: true,
        },
        orderBy: { canonicalName: "asc" },
      });
    }

    return apiSuccess({
      ...safePrincipal,
      ssnLastFour,
      reports: principal.reports.map(serializeReport),
      linkedEntities: linkedEntities.map((e) => ({
        id: e.id,
        canonicalName: e.canonicalName,
        state: e.state,
        createdAt: e.createdAt.toISOString(),
      })),
      feinValidation: principal.feinValidatedAt
        ? {
            isValid: principal.feinIsValid,
            provider: principal.feinValidProvider,
            validatedAt: principal.feinValidatedAt.toISOString(),
          }
        : null,
    });
  })
);
