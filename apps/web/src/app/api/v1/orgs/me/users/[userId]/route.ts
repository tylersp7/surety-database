import { NextRequest } from "next/server";
import { clerkClient } from "@clerk/nextjs/server";
import { prisma } from "@/lib/db";
import { withAuth, isPlatformAdmin, apiSuccess, apiError, parseBody } from "@/lib/api";
import { UpdateUserSchema } from "@surety/shared";
import { createLogger } from "@/lib/logger";

/**
 * PATCH /api/v1/orgs/me/users/:userId — Update user role/status.
 * Accessible by org_admin or platform admin.
 * Syncs role changes to Clerk publicMetadata for the fast auth path.
 */
export const PATCH = withAuth(async (req, { user, params }) => {
  if (user.role !== "org_admin" && !isPlatformAdmin(user)) {
    return apiError("FORBIDDEN", "Admin access required", 403);
  }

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
    return apiError("FORBIDDEN", "Cannot change your own admin role", 403);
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

    // Sync role change to Clerk metadata (skip pending/invited users)
    if (data.role && !updated.authSubject.startsWith("pending_")) {
      const clerk = await clerkClient();
      clerk.users
        .updateUserMetadata(updated.authSubject, {
          publicMetadata: { role: data.role },
        })
        .catch((err) => {
          createLogger("orgs/me/users/[userId]", req).error("Failed to sync role to Clerk", err instanceof Error ? err : undefined);
        });
    }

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
    createLogger("orgs/me/users/[userId]", req).error("Failed to update user", err instanceof Error ? err : undefined);
    return apiError("INTERNAL_ERROR", "Failed to update user", 500);
  }
});
