import { NextRequest } from "next/server";
import { withAuth, withVerifiedOrg, withActiveSubscription, withRoles, apiSuccess, apiError, parseBody } from "@/lib/api";
import { RequestUploadUrlSchema, EVIDENCE_MAX_FILES_PER_REPORT } from "@surety/shared";
import { prisma } from "@/lib/db";
import { getSupabase } from "@/lib/supabase";
import { createLogger } from "@/lib/logger";

/**
 * POST /api/v1/reports/:reportId/evidence/upload-url
 * Generate a signed upload URL for evidence file.
 */
export const POST = withAuth(
  withVerifiedOrg(
    withActiveSubscription(
    withRoles("reporter", "compliance", "org_admin")(
      async (req, { user, params }) => {
        const { reportId } = await params;

        // Verify report belongs to user's org
        const report = await prisma.report.findFirst({
          where: { id: reportId, reportingOrgId: user.orgId },
          include: { _count: { select: { evidence: true } } },
        });

        if (!report) {
          return apiError("NOT_FOUND", "Report not found", 404);
        }

        if (report.status !== "draft" && report.status !== "pending_approval") {
          return apiError(
            "REPORT_LOCKED",
            "Evidence cannot be added to published or retracted reports",
            409
          );
        }

        if (report._count.evidence >= EVIDENCE_MAX_FILES_PER_REPORT) {
          return apiError(
            "LIMIT_EXCEEDED",
            `Maximum ${EVIDENCE_MAX_FILES_PER_REPORT} files per report`,
            400
          );
        }

        try {
          const data = await parseBody(req, RequestUploadUrlSchema);

          const storageKey = `evidence/${user.orgId}/${reportId}/${crypto.randomUUID()}_${data.filename}`;

          const { data: uploadData, error } = await getSupabase().storage
            .from("evidence")
            .createSignedUploadUrl(storageKey);

          if (error) {
            createLogger("evidence/upload-url", req).error("Failed to create upload URL", { error: error.message });
            return apiError("STORAGE_ERROR", "Failed to create upload URL", 500);
          }

          return apiSuccess({
            uploadUrl: uploadData.signedUrl,
            storageKey,
            token: uploadData.token,
          });
        } catch (err) {
          if (err instanceof Error && err.name === "ZodError") {
            return apiError("VALIDATION_ERROR", "Invalid request body", 400, err);
          }
          createLogger("evidence/upload-url", req).error("Failed to generate upload URL", err instanceof Error ? err : undefined);
          return apiError("INTERNAL_ERROR", "Failed to generate upload URL", 500);
        }
      }
    )
  ))
);
