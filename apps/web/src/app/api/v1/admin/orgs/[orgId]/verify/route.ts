import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { withAuth, apiSuccess, apiError } from "@/lib/api";
import { z } from "zod";

const VerifyOrgSchema = z.object({
  action: z.enum(["approve", "reject"]),
  notes: z.string().max(2000).optional(),
});

/**
 * PATCH /api/v1/admin/orgs/:orgId/verify — Approve or reject org verification.
 *
 * Platform admin only. In MVP, "platform admin" is identified by a special role
 * or a hardcoded list of user IDs. For now we check org_admin role as a placeholder.
 *
 * TODO: Implement proper platform admin role check.
 */
export const PATCH = withAuth(
  async (
    req: NextRequest,
    { user, params }
  ) => {
    // TODO: Replace with proper platform admin check
    if (user.role !== "org_admin") {
      return apiError("FORBIDDEN", "Platform admin access required", 403);
    }

    const { orgId } = await params;

    try {
      const body = await req.json();
      const data = VerifyOrgSchema.parse(body);

      const org = await prisma.organization.update({
        where: { id: orgId },
        data: {
          verificationStatus: data.action === "approve" ? "verified" : "rejected",
          verificationNotes: data.notes ?? null,
        },
      });

      return apiSuccess({
        orgId: org.id,
        verificationStatus: org.verificationStatus,
      });
    } catch (err) {
      if (err instanceof Error && err.name === "ZodError") {
        return apiError("VALIDATION_ERROR", "Invalid request body", 400, err);
      }
      console.error("[admin/orgs/verify]", err);
      return apiError("INTERNAL_ERROR", "Failed to update verification", 500);
    }
  }
);
