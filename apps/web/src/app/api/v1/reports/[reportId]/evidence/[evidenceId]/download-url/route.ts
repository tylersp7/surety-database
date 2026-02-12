import { NextRequest } from "next/server";
import { withAuth, withVerifiedOrg, apiSuccess, apiError } from "@/lib/api";
import { prisma } from "@/lib/db";
import { getSupabase } from "@/lib/supabase";
import { logAudit } from "@/lib/audit";

/**
 * GET /api/v1/reports/:reportId/evidence/:evidenceId/download-url
 * Generate a signed download URL (5-minute TTL).
 */
export const GET = withAuth(
  withVerifiedOrg(async (req, { user, params }) => {
    const { reportId, evidenceId } = await params;

    // Check report access
    const report = await prisma.report.findUnique({
      where: { id: reportId },
      select: { reportingOrgId: true, status: true },
    });

    if (!report) {
      return apiError("NOT_FOUND", "Report not found", 404);
    }

    const isOwnOrg = report.reportingOrgId === user.orgId;
    const isPublished = report.status === "published" || report.status === "amended";
    if (!isOwnOrg && !isPublished) {
      return apiError("NOT_FOUND", "Report not found", 404);
    }

    const evidence = await prisma.evidenceAttachment.findFirst({
      where: { id: evidenceId, reportId },
    });

    if (!evidence) {
      return apiError("NOT_FOUND", "Evidence not found", 404);
    }

    if (evidence.scanStatus === "quarantined") {
      return apiError("QUARANTINED", "This file has been quarantined due to a security concern", 403);
    }
    if (evidence.scanStatus === "pending") {
      return apiError("SCAN_PENDING", "This file is still being scanned for security", 202);
    }

    const { data, error } = await getSupabase().storage
      .from("evidence")
      .createSignedUrl(evidence.storageKey, 300); // 5 min TTL

    if (error) {
      console.error("[evidence/download-url]", error);
      return apiError("STORAGE_ERROR", "Failed to create download URL", 500);
    }

    logAudit(user, "download_evidence", req, { reportId, evidenceId });

    return apiSuccess({ downloadUrl: data.signedUrl });
  })
);
