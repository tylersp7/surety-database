import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { withAuth, withPlatformAdmin, apiSuccess, apiError } from "@/lib/api";
import { logAudit } from "@/lib/audit";
import { clerkClient } from "@clerk/nextjs/server";
import { z } from "zod";
import { createLogger } from "@/lib/logger";

const VerifyOrgSchema = z.object({
  action: z.enum(["approve", "reject"]),
  notes: z.string().max(2000).optional(),
});

/**
 * PATCH /api/v1/admin/orgs/:orgId/verify — Approve or reject org verification.
 * Platform admin only. Also syncs orgVerified to Clerk metadata.
 */
export const PATCH = withAuth(
  withPlatformAdmin(async (req: NextRequest, { user, params }) => {
    const { orgId } = await params;

    try {
      const body = await req.json();
      const data = VerifyOrgSchema.parse(body);

      const isApproved = data.action === "approve";

      const org = await prisma.organization.update({
        where: { id: orgId },
        data: {
          verificationStatus: isApproved ? "verified" : "rejected",
          verificationNotes: data.notes ?? null,
        },
      });

      // Sync orgVerified to Clerk metadata for all users in this org
      syncOrgVerifiedToClerk(orgId, isApproved);

      logAudit(user, "verify_org", req, {
        decision: data.action,
        orgId,
        notes: data.notes,
      });

      return apiSuccess({
        orgId: org.id,
        verificationStatus: org.verificationStatus,
      });
    } catch (err) {
      if (err instanceof Error && err.name === "ZodError") {
        return apiError("VALIDATION_ERROR", "Invalid request body", 400, err);
      }
      createLogger("admin/orgs/[orgId]/verify", req).error("Failed to update verification", err instanceof Error ? err : undefined);
      return apiError("INTERNAL_ERROR", "Failed to update verification", 500);
    }
  })
);

/**
 * Sync orgVerified status to Clerk publicMetadata for all users in an org.
 * Fire-and-forget — failures are logged but don't affect the response.
 */
function syncOrgVerifiedToClerk(orgId: string, verified: boolean) {
  prisma.user
    .findMany({
      where: { orgId },
      select: { authSubject: true },
    })
    .then(async (users) => {
      const clerk = await clerkClient();
      for (const u of users) {
        clerk.users.updateUserMetadata(u.authSubject, {
          publicMetadata: { orgVerified: verified },
        }).catch((err) => {
          createLogger("admin/orgs/[orgId]/verify").error("Failed to sync Clerk metadata", err instanceof Error ? err : { authSubject: u.authSubject });
        });
      }
    })
    .catch((err) => {
      createLogger("admin/orgs/[orgId]/verify").error("Failed to sync Clerk metadata", err instanceof Error ? err : undefined);
    });
}
