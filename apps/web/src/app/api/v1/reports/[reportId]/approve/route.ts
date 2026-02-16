import { NextRequest } from "next/server";
import { prisma, refreshReportSummaries } from "@/lib/db";
import { withAuth, withVerifiedOrg, withRoles, apiSuccess, apiError } from "@/lib/api";
import { logAudit } from "@/lib/audit";
import { sendNotification } from "@/lib/notify";
import { invalidateSearchCache } from "@/lib/search-cache";

/**
 * POST /api/v1/reports/:reportId/approve — Approve a pending report.
 * Transitions: pending_approval → published
 * Only compliance or org_admin can approve.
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

      if (report.status !== "pending_approval") {
        return apiError(
          "INVALID_STATUS",
          `Can only approve reports in pending_approval status (current: ${report.status})`,
          409
        );
      }

      const updated = await prisma.report.update({
        where: { id: reportId },
        data: {
          status: "published",
          approvedById: user.userId,
          publishedAt: new Date(),
        },
      });

      logAudit(user, "approve_report", req, { reportId });
      refreshReportSummaries();
      invalidateSearchCache(user.orgId);

      // Notify the original reporter that their report was approved
      sendNotification("report_approved", {
        reportId: updated.id,
        submittedById: report.submittedById,
        orgId: user.orgId,
        publishedAt: updated.publishedAt,
      });

      return apiSuccess({
        reportId: updated.id,
        status: updated.status,
        publishedAt: updated.publishedAt,
      });
    })
  )
);
