import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { withAuth, withVerifiedOrg, withRoles, apiSuccess, apiError, parseBody } from "@/lib/api";
import { UpdateDisputeSchema } from "@surety/shared";
import { logAudit } from "@/lib/audit";
import { createLogger } from "@/lib/logger";

/**
 * PATCH /api/v1/disputes/:disputeId — Update dispute status and resolution.
 * Compliance or org_admin only.
 */
export const PATCH = withAuth(
  withVerifiedOrg(
    withRoles("compliance", "org_admin")(async (req, { user, params }) => {
      const { disputeId } = await params;

      // Verify this dispute is for a report from the user's org
      const dispute = await prisma.dispute.findFirst({
        where: {
          id: disputeId,
          report: { reportingOrgId: user.orgId },
        },
      });

      if (!dispute) {
        return apiError("NOT_FOUND", "Dispute not found", 404);
      }

      try {
        const data = await parseBody(req, UpdateDisputeSchema);

        const updated = await prisma.dispute.update({
          where: { id: disputeId },
          data: {
            status: data.status,
            resolutionNote: data.resolutionNote,
          },
        });

        logAudit(user, "update_dispute", req, {
          disputeId,
          newStatus: data.status,
        });

        return apiSuccess(updated);
      } catch (err) {
        if (err instanceof Error && err.name === "ZodError") {
          return apiError("VALIDATION_ERROR", "Invalid request body", 400, err);
        }
        createLogger("disputes/[disputeId]", req).error("Failed to update dispute", err instanceof Error ? err : undefined);
        return apiError("INTERNAL_ERROR", "Failed to update dispute", 500);
      }
    })
  )
);
