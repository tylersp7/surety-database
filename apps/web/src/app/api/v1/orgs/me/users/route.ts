import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import {
  withAuth,
  withRoles,
  apiSuccess,
  apiError,
  parseBody,
  parseQuery,
} from "@/lib/api";
import { InviteUserSchema, PaginationSchema } from "@surety/shared";

/**
 * GET /api/v1/orgs/me/users — List org users (org_admin only).
 */
export const GET = withAuth(
  withRoles("org_admin")(async (req, { user }) => {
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
  })
);

/**
 * POST /api/v1/orgs/me/users — Invite a user (org_admin only).
 *
 * Creates a local user record. The actual Clerk invitation
 * would be triggered separately (or via Clerk's invite API).
 */
export const POST = withAuth(
  withRoles("org_admin")(async (req, { user }) => {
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

      const newUser = await prisma.user.create({
        data: {
          orgId: user.orgId,
          authSubject: `pending_${crypto.randomUUID()}`, // placeholder until Clerk webhook fires
          email: data.email,
          fullName: data.fullName,
          role: data.role,
          isActive: false, // activated when Clerk webhook confirms sign-up
        },
      });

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
      console.error("[orgs/me/users POST]", err);
      return apiError("INTERNAL_ERROR", "Failed to invite user", 500);
    }
  })
);
