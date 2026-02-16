import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { withAuth, withVerifiedOrg, apiSuccess, apiError, parseBody } from "@/lib/api";
import { UpdateOrgSchema } from "@surety/shared";
import { createLogger } from "@/lib/logger";

/**
 * GET /api/v1/orgs/me — Current org profile.
 */
export const GET = withAuth(async (_req, { user }) => {
  const org = await prisma.organization.findUnique({
    where: { id: user.orgId },
  });

  if (!org) {
    return apiError("NOT_FOUND", "Organization not found", 404);
  }

  return apiSuccess(org);
});

/**
 * PATCH /api/v1/orgs/me — Update org profile (org_admin only).
 */
export const PATCH = withAuth(async (req, { user }) => {
  if (user.role !== "org_admin") {
    return apiError("FORBIDDEN", "Only org admins can update organization", 403);
  }

  try {
    const data = await parseBody(req, UpdateOrgSchema);

    const org = await prisma.organization.update({
      where: { id: user.orgId },
      data,
    });

    return apiSuccess(org);
  } catch (err) {
    if (err instanceof Error && err.name === "ZodError") {
      return apiError("VALIDATION_ERROR", "Invalid request body", 400, err);
    }
    createLogger("orgs/me", req).error("Failed to update organization", err instanceof Error ? err : undefined);
    return apiError("INTERNAL_ERROR", "Failed to update organization", 500);
  }
});
