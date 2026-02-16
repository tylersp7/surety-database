import { NextRequest } from "next/server";
import { clerkClient } from "@clerk/nextjs/server";
import { prisma } from "@/lib/db";
import {
  withAuth,
  isPlatformAdmin,
  apiSuccess,
  apiError,
  parseBody,
  parseQuery,
} from "@/lib/api";
import { InviteUserSchema, PaginationSchema } from "@surety/shared";
import { createLogger } from "@/lib/logger";

/**
 * GET /api/v1/orgs/me/users — List org users (org_admin or platform admin).
 */
export const GET = withAuth(async (req, { user }) => {
  if (user.role !== "org_admin" && !isPlatformAdmin(user)) {
    return apiError("FORBIDDEN", "Admin access required", 403);
  }

  const { page, pageSize } = parseQuery(req, PaginationSchema);

  const [users, total] = await Promise.all([
    prisma.user.findMany({
      where: { orgId: user.orgId },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.user.count({ where: { orgId: user.orgId } }),
  ]);

  return apiSuccess({
    data: users,
    pagination: {
      total,
      page,
      pageSize,
      totalPages: Math.ceil(total / pageSize),
    },
  });
});

/**
 * POST /api/v1/orgs/me/users — Invite a user (org_admin or platform admin).
 *
 * Creates a local user record and sends a Clerk invitation email.
 * The invited user's Clerk publicMetadata is pre-set with orgId/role
 * so resolveUser() works on first login.
 */
export const POST = withAuth(async (req, { user }) => {
  if (user.role !== "org_admin" && !isPlatformAdmin(user)) {
    return apiError("FORBIDDEN", "Admin access required", 403);
  }

  try {
    const data = await parseBody(req, InviteUserSchema);

    // Check if email already exists in this org
    const existing = await prisma.user.findFirst({
      where: { orgId: user.orgId, email: data.email },
    });
    if (existing) {
      return apiError(
        "DUPLICATE",
        "A user with this email already exists in your organization",
        409
      );
    }

    // Look up org verification status for metadata
    const org = await prisma.organization.findUnique({
      where: { id: user.orgId },
      select: { verificationStatus: true },
    });

    const newUser = await prisma.user.create({
      data: {
        orgId: user.orgId,
        authSubject: `pending_${crypto.randomUUID()}`,
        email: data.email,
        fullName: data.fullName,
        role: data.role,
        isActive: false, // activated when Clerk webhook confirms sign-up
      },
    });

    // Send Clerk invitation email
    const clerk = await clerkClient();
    try {
      await clerk.invitations.createInvitation({
        emailAddress: data.email,
        redirectUrl: `${process.env.NEXT_PUBLIC_APP_URL}/app`,
        publicMetadata: {
          userId: newUser.id,
          orgId: user.orgId,
          role: data.role,
          orgVerified: org?.verificationStatus === "verified",
        },
        ignoreExisting: true,
      });
    } catch (inviteErr) {
      // Clean up the pending user if Clerk invitation fails
      await prisma.user.delete({ where: { id: newUser.id } });
      createLogger("orgs/me/users", req).error("Clerk invitation failed", inviteErr instanceof Error ? inviteErr : undefined);
      return apiError(
        "INVITATION_FAILED",
        "Failed to send invitation email",
        500
      );
    }

    return apiSuccess(
      {
        userId: newUser.id,
        email: newUser.email,
        role: newUser.role,
        status: "invited",
      },
      201
    );
  } catch (err) {
    if (err instanceof Error && err.name === "ZodError") {
      return apiError("VALIDATION_ERROR", "Invalid request body", 400, err);
    }
    createLogger("orgs/me/users", req).error("Failed to invite user", err instanceof Error ? err : undefined);
    return apiError("INTERNAL_ERROR", "Failed to invite user", 500);
  }
});
