import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { withAuth, apiSuccess, apiError } from "@/lib/api";

/**
 * POST /api/v1/orgs/me/verify — Submit verification documents (org_admin only).
 * Sets org status to "pending" (already default, but ensures re-submission works).
 *
 * In MVP, verification docs are uploaded via Supabase Storage and
 * the org just signals they're ready for review.
 */
export const POST = withAuth(async (_req, { user }) => {
  if (user.role !== "org_admin") {
    return apiError("FORBIDDEN", "Only org admins can submit verification", 403);
  }

  const org = await prisma.organization.update({
    where: { id: user.orgId },
    data: {
      verificationStatus: "pending",
      verificationNotes: "Verification documents submitted, awaiting review.",
    },
  });

  return apiSuccess({
    orgId: org.id,
    verificationStatus: org.verificationStatus,
  });
});
