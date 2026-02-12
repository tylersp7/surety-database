import { NextRequest } from "next/server";
import { withAuth, withVerifiedOrg, withRoles, apiSuccess, apiError, parseBody } from "@/lib/api";
import { ConfirmUploadSchema } from "@surety/shared";
import { prisma } from "@/lib/db";

/**
 * POST /api/v1/reports/:reportId/evidence/confirm
 * Confirm an evidence file upload and create the DB record.
 */
export const POST = withAuth(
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

          return apiSuccess({ evidenceId: evidence.id, filename: cleanFilename }, 201);
        } catch (err) {
          if (err instanceof Error && err.name === "ZodError") {
            return apiError("VALIDATION_ERROR", "Invalid request body", 400, err);
          }
          console.error("[evidence/confirm]", err);
          return apiError("INTERNAL_ERROR", "Failed to confirm upload", 500);
        }
      }
    )
  )
);
