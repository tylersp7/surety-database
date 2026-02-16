import { NextRequest } from "next/server";
import { prisma, refreshReportSummaries } from "@/lib/db";
import { withAuth, withVerifiedOrg, withActiveSubscription, withRoles, apiSuccess, apiError } from "@/lib/api";
import { logAudit } from "@/lib/audit";

/**
 * POST /api/v1/reports/:reportId/submit — Submit draft for approval.
 * Transitions: draft → pending_approval
 */
export const POST = withAuth(
  withVerifiedOrg(
    withActiveSubscription(
    withRoles("reporter", "compliance", "org_admin")(
      async (req, { user, params }) => {
        const { reportId } = await params;

        const report = await prisma.report.findFirst({
          where: { id: reportId, reportingOrgId: user.orgId },
        });

        if (!report) {
          return apiError("NOT_FOUND", "Report not found", 404);
        }

        if (report.status !== "draft") {
          return apiError(
            "INVALID_STATUS",
            `Can only submit reports in draft status (current: ${report.status})`,
            409
          );
        }

        // Optional: enforce minimum narrative quality score
        const minScore = process.env.NARRATIVE_MIN_SCORE
          ? parseInt(process.env.NARRATIVE_MIN_SCORE, 10)
          : 0;
        if (
          minScore > 0 &&
          report.narrativeScore !== null &&
          report.narrativeScore < minScore
        ) {
          return apiError(
            "NARRATIVE_QUALITY",
            `Narrative quality score (${report.narrativeScore}) is below the minimum threshold (${minScore}). Please improve the narrative summary before submitting.`,
            422
          );
        }

        const updated = await prisma.report.update({
          where: { id: reportId },
          data: { status: "pending_approval" },
        });

        logAudit(user, "submit_for_approval", req, { reportId });
        refreshReportSummaries();

        return apiSuccess({
          reportId: updated.id,
          status: updated.status,
        });
      }
    )
  ))
);
