import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { withAuth, withRoles, apiSuccess, apiError, parseBody } from "@/lib/api";
import { UpdateUserSchema } from "@surety/shared";

/**
 * PATCH /api/v1/orgs/me/users/:userId — Update user role/status (org_admin only).
 */
export const PATCH = withAuth(
  withRoles("org_admin")(async (req, { user, params }) => {
    const { userId } = await params;

    // Ensure target user belongs to same org
    const targetUser = await prisma.user.findFirst({
      where: { id: userId, orgId: user.orgId },
    });

    if (!targetUser) {
      return apiError("NOT_FOUND", "User not found in your organization", 404);
    }

    // Prevent demoting yourself
    if (targetUser.id === user.userId && targetUser.role === "org_admin") {
      return apiError(
        "FORBIDDEN",
        "Cannot change your own admin role",
        403
      );
    }

    try {
      const data = await parseBody(req, UpdateUserSchema);

      const updated = await prisma.user.update({
        where: { id: userId },
        data: {
          role: data.role,
          isActive: data.isActive,
        },
      });

      return apiSuccess({
        userId: updated.id,
        email: updated.email,
        role: updated.role,
        isActive: updated.isActive,
      });
    } catch (err) {
      if (err instanceof Error && err.name === "ZodError") {
        return apiError("VALIDATION_ERROR", "Invalid request body", 400, err);
      }
      console.error("[orgs/me/users PATCH]", err);
      return apiError("INTERNAL_ERROR", "Failed to update user", 500);
    }
  })
);
