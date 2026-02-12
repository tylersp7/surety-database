import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { withAuth, withVerifiedOrg, apiSuccess, apiError } from "@/lib/api";

/**
 * GET /api/v1/reports/:reportId/versions — Version history for a report.
 */
export const GET = withAuth(
  withVerifiedOrg(async (req, { user, params }) => {
    const { reportId } = await params;

    // Check access
    const report = await prisma.report.findUnique({
      where: { id: reportId },
      select: { reportingOrgId: true, status: true },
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

    const versions = await prisma.reportVersion.findMany({
      where: { reportId },
      orderBy: { versionNum: "desc" },
      include: {
        changedBy: {
          select: { id: true, fullName: true, email: true },
        },
      },
    });

    return apiSuccess(versions);
  })
);
