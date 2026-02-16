import { NextRequest } from "next/server";
import { prisma, refreshReportSummaries } from "@/lib/db";
import { withAuth, withVerifiedOrg, withRoles, apiSuccess, apiError } from "@/lib/api";
import { logAudit } from "@/lib/audit";
import { invalidateSearchCache } from "@/lib/search-cache";

/**
 * POST /api/v1/reports/:reportId/retract — Retract a published report.
 * Transitions: published | amended → retracted
 * Only compliance or org_admin can retract.
 */
export const POST = withAuth(
  withVerifiedOrg(
    withRoles("compliance", "org_admin")(async (req, { user, params }) => {
      const { reportId } = await params;

      const report = await prisma.report.findFirst({
        where: { id: reportId, reportingOrgId: user.orgId },
      });

      if (!report) {
        return apiError("NOT_FOUND", "Report not found", 404);
      }

      if (!["published", "amended"].includes(report.status)) {
        return apiError(
          "INVALID_STATUS",
          `Can only retract published/amended reports (current: ${report.status})`,
          409
        );
      }

      const updated = await prisma.report.update({
        where: { id: reportId },
        data: {
          status: "retracted",
          retractedAt: new Date(),
        },
      });

      refreshReportSummaries();
      invalidateSearchCache(user.orgId);
      logAudit(user, "retract_report", req, { reportId });

      return apiSuccess({
        reportId: updated.id,
        status: updated.status,
        retractedAt: updated.retractedAt,
      });
    })
  )
);
