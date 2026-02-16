import { NextRequest } from "next/server";
import { prisma, refreshReportSummaries } from "@/lib/db";
import {
  withAuth,
  withVerifiedOrg,
  withRoles,
  apiSuccess,
  apiError,
  parseBody,
} from "@/lib/api";
import { UpdateReportSchema, REPORT_DISPLAY_WINDOW_YEARS } from "@surety/shared";
import { logAudit } from "@/lib/audit";
import { serializeReport, bigIntSafeJson } from "@/lib/serialize";
import { createLogger } from "@/lib/logger";
import { invalidateSearchCache } from "@/lib/search-cache";

/**
 * GET /api/v1/reports/:reportId — Report detail.
 *
 * Reporting org sees any status. Other verified orgs see only published/amended.
 */
export const GET = withAuth(
  withVerifiedOrg(async (req, { user, params }) => {
    const { reportId } = await params;

    const report = await prisma.report.findUnique({
      where: { id: reportId },
      include: {
        principal: {
          select: {
            id: true,
            canonicalName: true,
            state: true,
            principalType: true,
          },
        },
        evidence: {
          select: {
            id: true,
            filename: true,
            mimeType: true,
            scanStatus: true,
            uploadedAt: true,
          },
        },
      },
    });

    if (!report) {
      return apiError("NOT_FOUND", "Report not found", 404);
    }

    // Visibility check
    const isOwnOrg = report.reportingOrgId === user.orgId;
    const isPublished = report.status === "published" || report.status === "amended";

    if (!isOwnOrg && !isPublished) {
      return apiError("NOT_FOUND", "Report not found", 404);
    }

    // 7-year display window: hide old reports from non-owning orgs
    if (!isOwnOrg) {
      const cutoff = new Date();
      cutoff.setFullYear(cutoff.getFullYear() - REPORT_DISPLAY_WINDOW_YEARS);
      if (report.eventDate < cutoff) {
        return apiError("NOT_FOUND", "Report not found", 404);
      }
    }

    logAudit(user, "view_report", req, { reportId });

    // Flatten principal into top-level fields to match frontend interface
    const { principal, evidence, ...rest } = report;
    return apiSuccess({
      ...serializeReport(rest),
      principalId: principal.id,
      principalName: principal.canonicalName,
      principalType: principal.principalType,
      evidence,
    });
  })
);

/**
 * PATCH /api/v1/reports/:reportId — Update report (draft or amend published).
 *
 * Only the reporting org can update. Creates a version snapshot.
 */
export const PATCH = withAuth(
  withVerifiedOrg(
    withRoles("reporter", "compliance", "org_admin")(
      async (req, { user, params }) => {
        const { reportId } = await params;

        const report = await prisma.report.findFirst({
          where: { id: reportId, reportingOrgId: user.orgId },
        });

        if (!report) {
          return apiError("NOT_FOUND", "Report not found", 404);
        }

        // Can only update drafts or amend published reports
        if (!["draft", "published"].includes(report.status)) {
          return apiError(
            "INVALID_STATUS",
            `Cannot update a report with status "${report.status}"`,
            409
          );
        }

        try {
          const data = await parseBody(req, UpdateReportSchema);

          // Get next version number
          const lastVersion = await prisma.reportVersion.findFirst({
            where: { reportId },
            orderBy: { versionNum: "desc" },
          });
          const nextVersion = (lastVersion?.versionNum ?? 0) + 1;

          // Update report + create version in transaction
          const [updated] = await prisma.$transaction([
            prisma.report.update({
              where: { id: reportId },
              data: {
                ...data,
                eventDate: data.eventDate ? new Date(data.eventDate) : undefined,
                status: report.status === "published" ? "amended" : "draft",
              },
            }),
            prisma.reportVersion.create({
              data: {
                reportId,
                versionNum: nextVersion,
                changedById: user.userId,
                changeSummary: data.changeSummary ?? "Report updated",
                snapshotJson: bigIntSafeJson({
                    ...report,
                    ...data,
                    eventDate: data.eventDate ?? report.eventDate,
                  }),
              },
            }),
          ]);

          logAudit(user, "update_report", req, {
            reportId,
            version: nextVersion,
          });

          // Refresh materialized view when published report is amended
          if (report.status === "published") {
            refreshReportSummaries();
            invalidateSearchCache(user.orgId);
          }

          return apiSuccess(serializeReport(updated));
        } catch (err) {
          if (err instanceof Error && err.name === "ZodError") {
            return apiError(
              "VALIDATION_ERROR",
              "Invalid request body",
              400,
              err
            );
          }
          const log = createLogger("reports/[reportId]", req);
          log.error("Failed to update report", err instanceof Error ? err : undefined);
          return apiError("INTERNAL_ERROR", "Failed to update report", 500);
        }
      }
    )
  )
);
