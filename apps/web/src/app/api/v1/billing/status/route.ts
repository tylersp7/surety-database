import { NextRequest } from "next/server";
import { withAuth, apiSuccess, apiError } from "@/lib/api";
import { prisma } from "@/lib/db";

/**
 * GET /api/v1/billing/status
 * Returns the current org's subscription status.
 */
export const GET = withAuth(async (_req, { user }) => {
  const org = await prisma.organization.findUnique({
    where: { id: user.orgId },
    select: {
      subscriptionStatus: true,
      subscriptionPlan: true,
      trialEndsAt: true,
      stripeCustomerId: true,
    },
  });

  if (!org) {
    return apiError("NOT_FOUND", "Organization not found", 404);
  }

  return apiSuccess({
    subscriptionStatus: org.subscriptionStatus,
    subscriptionPlan: org.subscriptionPlan,
    trialEndsAt: org.trialEndsAt?.toISOString() ?? null,
    hasStripeCustomer: !!org.stripeCustomerId,
  });
});
