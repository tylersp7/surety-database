import { NextRequest } from "next/server";
import { withAuth, withVerifiedOrg, withActiveSubscription, withRoles, apiSuccess, apiError, parseBody } from "@/lib/api";
import { ConfirmUploadSchema } from "@surety/shared";
import { prisma } from "@/lib/db";
import { logAudit } from "@/lib/audit";
import { sendNotification } from "@/lib/notify";
import { createLogger } from "@/lib/logger";

/**
 * POST /api/v1/reports/:reportId/evidence/confirm
 * Confirm an evidence file upload and create the DB record.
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

        if (report.status !== "draft" && report.status !== "pending_approval") {
          return apiError(
            "REPORT_LOCKED",
            "Evidence cannot be added to published or retracted reports",
            409
          );
        }

        try {
          const data = await parseBody(req, ConfirmUploadSchema);

          // Extract filename from storage key
          const filename = data.storageKey.split("/").pop() ?? "unknown";
          // Remove UUID prefix from filename
          const cleanFilename = filename.replace(/^[a-f0-9-]+_/, "");

          const evidence = await prisma.evidenceAttachment.create({
            data: {
              reportId,
              storageKey: data.storageKey,
              filename: cleanFilename,
              mimeType: null, // determined from original request
              sha256: data.sha256,
              uploadedById: user.userId,
            },
          });

          logAudit(user, "upload_evidence", req, {
            reportId,
            evidenceId: evidence.id,
            filename: cleanFilename,
          });

          // Queue virus scan via webhook outbox (retries handled by cron)
          sendNotification("virus_scan", {
            evidenceId: evidence.id,
            storagePath: data.storageKey,
            callbackUrl: `${process.env.NEXT_PUBLIC_APP_URL}/api/v1/webhooks/scan-result`,
          });

          return apiSuccess({ evidenceId: evidence.id, filename: cleanFilename }, 201);
        } catch (err) {
          if (err instanceof Error && err.name === "ZodError") {
            return apiError("VALIDATION_ERROR", "Invalid request body", 400, err);
          }
          createLogger("evidence/confirm", req).error("Failed to confirm upload", err instanceof Error ? err : undefined);
          return apiError("INTERNAL_ERROR", "Failed to confirm upload", 500);
        }
      }
    )
  ))
);
