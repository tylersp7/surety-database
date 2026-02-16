import { NextRequest, NextResponse } from "next/server";
import { withAuth, withVerifiedOrg, apiSuccess, apiError } from "@/lib/api";
import { prisma } from "@/lib/db";
import { getSupabase } from "@/lib/supabase";
import { logAudit } from "@/lib/audit";
import { checkDownloadRateLimit, rateLimitHeaders } from "@/lib/rate-limit";
import { createLogger } from "@/lib/logger";

/**
 * GET /api/v1/reports/:reportId/evidence/:evidenceId/download-url
 * Generate a signed download URL (5-minute TTL).
 */
export const GET = withAuth(
  withVerifiedOrg(async (req, { user, params }) => {
    const { reportId, evidenceId } = await params;

    // Rate limit evidence downloads per org
    const org = await prisma.organization.findUnique({
      where: { id: user.orgId },
      select: { subscriptionPlan: true },
    });
    const rateResult = await checkDownloadRateLimit(user.orgId, org?.subscriptionPlan ?? null);
    if (!rateResult.success) {
      return NextResponse.json(
        { error: { code: "RATE_LIMITED", message: "Too many download requests. Try again later." } },
        { status: 429, headers: rateLimitHeaders(rateResult) }
      );
    }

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
      createLogger("evidence/download-url", req).error("Failed to create download URL", { error: error.message });
      return apiError("STORAGE_ERROR", "Failed to create download URL", 500);
    }

    logAudit(user, "download_evidence", req, { reportId, evidenceId });

    return NextResponse.json(
      { data: { downloadUrl: data.signedUrl, sha256: evidence.sha256, filename: evidence.filename } },
      { headers: rateLimitHeaders(rateResult) }
    );
  })
);
