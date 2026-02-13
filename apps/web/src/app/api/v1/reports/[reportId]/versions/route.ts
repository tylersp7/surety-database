import { prisma } from "@/lib/db";
import { withAuth, withVerifiedOrg, apiSuccess, apiError } from "@/lib/api";
import { REPORT_DISPLAY_WINDOW_YEARS } from "@surety/shared";

/**
 * GET /api/v1/reports/:reportId/versions — Version history for a report.
 *
 * Own org sees versions for any report. Other verified orgs see only
 * for published/amended reports within the 7-year display window.
 */
export const GET = withAuth(
  withVerifiedOrg(async (_req, { user, params }) => {
    const { reportId } = await params;

    const report = await prisma.report.findUnique({
      where: { id: reportId },
      select: { reportingOrgId: true, status: true, eventDate: true },
    });

    if (!report) {
      return apiError("NOT_FOUND", "Report not found", 404);
    }

    const isOwnOrg = report.reportingOrgId === user.orgId;
    const isPublished =
      report.status === "published" || report.status === "amended";

    if (!isOwnOrg && !isPublished) {
      return apiError("NOT_FOUND", "Report not found", 404);
    }

    if (!isOwnOrg) {
      const cutoff = new Date();
      cutoff.setFullYear(cutoff.getFullYear() - REPORT_DISPLAY_WINDOW_YEARS);
      if (report.eventDate < cutoff) {
        return apiError("NOT_FOUND", "Report not found", 404);
      }
    }

    const versions = await prisma.reportVersion.findMany({
      where: { reportId },
      orderBy: { versionNum: "desc" },
      select: {
        id: true,
        versionNum: true,
        changeSummary: true,
        createdAt: true,
        changedBy: {
          select: { fullName: true },
        },
      },
    });

    return apiSuccess({
      versions: versions.map((v) => ({
        id: v.id,
        versionNum: v.versionNum,
        changeSummary: v.changeSummary,
        changedByName: v.changedBy?.fullName ?? null,
        createdAt: v.createdAt,
      })),
    });
  })
);
