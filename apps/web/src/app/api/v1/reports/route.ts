import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import {
  withAuth,
  withVerifiedOrg,
  withRoles,
  apiSuccess,
  apiError,
  parseBody,
} from "@/lib/api";
import {
  CreateReportSchema,
  normalizePrincipalName,
  normalizeLicenseNumber,
} from "@surety/shared";
import { logAudit } from "@/lib/audit";

/**
 * POST /api/v1/reports — Create a new report (draft).
 *
 * Resolves or creates the principal, then creates the report.
 * Reporter, compliance, or org_admin roles required.
 */
export const POST = withAuth(
  withVerifiedOrg(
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
        } else {
          // Create new principal
          const principal = await prisma.principal.create({
            data: {
              principalType: data.principal.principalType,
              canonicalName: data.principal.canonicalName,
              nameNormalized,
              state: data.principal.state,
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
            },
          });
          principalId = principal.id;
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
          },
        });

        // Create initial version snapshot
        await prisma.reportVersion.create({
          data: {
            reportId: report.id,
            versionNum: 1,
            changedById: user.userId,
            changeSummary: "Initial draft created",
            snapshotJson: JSON.parse(JSON.stringify(report)),
          },
        });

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
        console.error("[reports POST]", err);
        return apiError("INTERNAL_ERROR", "Failed to create report", 500);
      }
    })
  )
);
