import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import {
  withAuth,
  withVerifiedOrg,
  withActiveSubscription,
  withRoles,
  apiSuccess,
  apiError,
  parseBody,
  parseQuery,
} from "@/lib/api";
import {
  CreateReportSchema,
  PaginationSchema,
  ReportStatus,
  normalizePrincipalName,
  normalizeLicenseNumber,
  normalizePhoneNumber,
  normalizeFein,
} from "@surety/shared";
import { z } from "zod";
import { logAudit } from "@/lib/audit";
import { serializeReport, bigIntSafeJson } from "@/lib/serialize";
import { hashSsnLastFour, encryptSsnLastFour, isSsnEnabled } from "@/lib/ssn";
import { createLogger } from "@/lib/logger";
import { scoreNarrative, isNarrativeScoringEnabled } from "@/lib/narrative-scoring";

// ─── Query schema for GET ────────────────────────────────

const ListReportsQuery = PaginationSchema.extend({
  status: z.nativeEnum(ReportStatus).optional(),
});

// ─── GET /api/v1/reports ─────────────────────────────────

/**
 * GET /api/v1/reports — List the current org's reports.
 * Supports optional `status` filter and pagination.
 */
export const GET = withAuth(async (req, { user }) => {
  try {
    const { page, pageSize, status } = parseQuery(req, ListReportsQuery);

    const where = {
      reportingOrgId: user.orgId,
      ...(status ? { status } : {}),
    };

    const [reports, total, statusCounts] = await Promise.all([
      prisma.report.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          principal: {
            select: { canonicalName: true, state: true },
          },
          submittedBy: {
            select: { fullName: true },
          },
        },
      }),
      prisma.report.count({ where }),
      prisma.report.groupBy({
        by: ["status"],
        where: { reportingOrgId: user.orgId },
        _count: true,
      }),
    ]);

    // Build counts object with all statuses defaulted to 0
    const counts: Record<string, number> = {
      draft: 0,
      pending_approval: 0,
      published: 0,
      amended: 0,
      retracted: 0,
    };
    for (const row of statusCounts) {
      counts[row.status] = row._count;
    }

    return apiSuccess({
      reports: reports.map((r) => {
        const { principal, submittedBy, ...rest } = r;
        return {
          ...serializeReport(rest),
          principalName: principal.canonicalName,
          principalState: principal.state,
          submittedAt: r.updatedAt,
          submittedByName: submittedBy?.fullName ?? null,
        };
      }),
      total,
      counts,
    });
  } catch (err) {
    if (err instanceof Error && err.name === "ZodError") {
      return apiError("VALIDATION_ERROR", "Invalid query parameters", 400, err);
    }
    const log = createLogger("reports", req);
    log.error("Failed to list reports", err instanceof Error ? err : undefined);
    return apiError("INTERNAL_ERROR", "Failed to list reports", 500);
  }
});

/**
 * POST /api/v1/reports — Create a new report (draft).
 *
 * Resolves or creates the principal, then creates the report.
 * Reporter, compliance, or org_admin roles required.
 *
 * Now handles: SSN last 4 (encrypted + hashed), FEIN, DOB,
 * spouse name, phone, and associated individuals.
 */
export const POST = withAuth(
  withVerifiedOrg(
    withActiveSubscription(
    withRoles("reporter", "compliance", "org_admin")(async (req, { user }) => {
      try {
        const data = await parseBody(req, CreateReportSchema);
        const nameNormalized = normalizePrincipalName(
          data.principal.canonicalName
        );

        // Resolve or create principal
        let principalId: string;

        // Try exact match on normalized name + state
        const existing = await prisma.principal.findFirst({
          where: {
            nameNormalized,
            ...(data.principal.state ? { state: data.principal.state } : {}),
          },
        });

        if (existing) {
          principalId = existing.id;

          // Update principal with new info if provided and not already set
          const updates: Record<string, unknown> = {};
          if (data.principal.fein && !existing.fein) {
            updates.fein = normalizeFein(data.principal.fein);
          }
          if (data.principal.dateOfBirth && !existing.dateOfBirth) {
            updates.dateOfBirth = new Date(data.principal.dateOfBirth);
          }
          if (data.principal.spouseName && !existing.spouseName) {
            updates.spouseName = data.principal.spouseName;
            updates.spouseNameNormalized = normalizePrincipalName(data.principal.spouseName);
          }
          if (data.principal.phoneNumber && !existing.phoneNumber) {
            updates.phoneNumber = normalizePhoneNumber(data.principal.phoneNumber);
          }
          if (data.principal.ssnLastFour && !existing.ssnLastFourHash && isSsnEnabled()) {
            updates.ssnLastFourEnc = encryptSsnLastFour(data.principal.ssnLastFour);
            updates.ssnLastFourHash = hashSsnLastFour(data.principal.ssnLastFour);
          }
          // Address fields
          if (data.principal.address1 && !existing.address1) updates.address1 = data.principal.address1;
          if (data.principal.city && !existing.city) updates.city = data.principal.city;
          if (data.principal.addressState && !existing.addressState) updates.addressState = data.principal.addressState;
          if (data.principal.zip && !existing.zip) updates.zip = data.principal.zip;

          if (Object.keys(updates).length > 0) {
            await prisma.principal.update({
              where: { id: principalId },
              data: updates,
            });
          }
        } else {
          // Prepare SSN fields
          let ssnLastFourEnc: string | undefined;
          let ssnLastFourHash: string | undefined;
          if (data.principal.ssnLastFour && isSsnEnabled()) {
            ssnLastFourEnc = encryptSsnLastFour(data.principal.ssnLastFour);
            ssnLastFourHash = hashSsnLastFour(data.principal.ssnLastFour);
          }

          // Create new principal
          const principal = await prisma.principal.create({
            data: {
              principalType: data.principal.principalType,
              canonicalName: data.principal.canonicalName,
              nameNormalized,
              state: data.principal.state,
              ssnLastFourEnc,
              ssnLastFourHash,
              fein: data.principal.fein ? normalizeFein(data.principal.fein) : undefined,
              dateOfBirth: data.principal.dateOfBirth
                ? new Date(data.principal.dateOfBirth)
                : undefined,
              spouseName: data.principal.spouseName,
              spouseNameNormalized: data.principal.spouseName
                ? normalizePrincipalName(data.principal.spouseName)
                : undefined,
              phoneNumber: data.principal.phoneNumber
                ? normalizePhoneNumber(data.principal.phoneNumber)
                : undefined,
              address1: data.principal.address1,
              address2: data.principal.address2,
              city: data.principal.city,
              addressState: data.principal.addressState,
              zip: data.principal.zip,
              identifiers: data.principal.identifiers
                ? {
                    createMany: {
                      data: data.principal.identifiers.map((id) => ({
                        idType: id.idType,
                        idValue:
                          id.idType === "contractor_license"
                            ? normalizeLicenseNumber(id.idValue)
                            : id.idValue,
                        idState: id.idState,
                      })),
                    },
                  }
                : undefined,
              aliases: data.principal.aliases
                ? {
                    createMany: {
                      data: data.principal.aliases.map((alias) => ({
                        alias,
                        aliasNormalized: normalizePrincipalName(alias),
                      })),
                    },
                  }
                : undefined,
              associates: data.principal.associates
                ? {
                    createMany: {
                      data: data.principal.associates.map((assoc) => ({
                        name: assoc.name,
                        nameNormalized: normalizePrincipalName(assoc.name),
                        relationship: assoc.relationship,
                        ssnLastFourHash:
                          assoc.ssnLastFour && isSsnEnabled()
                            ? hashSsnLastFour(assoc.ssnLastFour)
                            : undefined,
                      })),
                    },
                  }
                : undefined,
            },
          });
          principalId = principal.id;
        }

        // If principal already existed, still add new associates
        if (existing && data.principal.associates?.length) {
          await prisma.principalAssociate.createMany({
            data: data.principal.associates.map((assoc) => ({
              principalId,
              name: assoc.name,
              nameNormalized: normalizePrincipalName(assoc.name),
              relationship: assoc.relationship,
              ssnLastFourHash:
                assoc.ssnLastFour && isSsnEnabled()
                  ? hashSsnLastFour(assoc.ssnLastFour)
                  : undefined,
            })),
            skipDuplicates: true,
          });
        }

        // Create report
        const report = await prisma.report.create({
          data: {
            principalId,
            reportingOrgId: user.orgId,
            bondType: data.bondType,
            eventType: data.eventType,
            jurisdictionState: data.jurisdictionState,
            eventDate: new Date(data.eventDate),
            bondAmountCents: data.bondAmountCents,
            claimPaidCents: data.claimPaidCents,
            outstandingBalanceCents: data.outstandingBalanceCents,
            narrativeSummary: data.narrativeSummary,
            bondNumber: data.bondNumber,
            internalClaimId: data.internalClaimId,
            status: "draft",
            submittedById: user.userId,
            attestedAt: new Date(),
          },
        });

        // Create initial version snapshot
        await prisma.reportVersion.create({
          data: {
            reportId: report.id,
            versionNum: 1,
            changedById: user.userId,
            changeSummary: "Initial draft created",
            snapshotJson: bigIntSafeJson(report),
          },
        });

        // Fire-and-forget: score narrative quality via LLM
        if (data.narrativeSummary && isNarrativeScoringEnabled()) {
          scoreNarrative(data.narrativeSummary, {
            bondType: data.bondType,
            eventType: data.eventType,
            bondAmountCents: data.bondAmountCents,
            claimPaidCents: data.claimPaidCents,
          }).then((result) => {
            if (result.score >= 0) {
              prisma.report.update({
                where: { id: report.id },
                data: {
                  narrativeScore: result.score,
                  narrativeFeedback: result.feedback,
                },
              }).catch(() => {}); // Best-effort update
            }
          }).catch(() => {}); // Never block
        }

        logAudit(user, "create_report", req, {
          reportId: report.id,
          principalId,
        });

        return apiSuccess(
          {
            reportId: report.id,
            principalId,
            status: report.status,
          },
          201
        );
      } catch (err) {
        if (err instanceof Error && err.name === "ZodError") {
          return apiError("VALIDATION_ERROR", "Invalid request body", 400, err);
        }
        const log = createLogger("reports", req);
        log.error("Failed to create report", err instanceof Error ? err : undefined);
        return apiError("INTERNAL_ERROR", "Failed to create report", 500);
      }
    })
  ))
);
