import { NextRequest } from "next/server";
import { withAuth, apiError, apiSuccess } from "@/lib/api";
import { prisma } from "@/lib/db";
import { getStripe } from "@/lib/stripe";

/**
 * POST /api/v1/billing/portal
 * Creates a Stripe Customer Portal session for managing subscriptions.
 */
export const POST = withAuth(async (req, { user }) => {
  const org = await prisma.organization.findUnique({
    where: { id: user.orgId },
    select: { stripeCustomerId: true },
  });

  if (!org?.stripeCustomerId) {
    return apiError(
      "NO_BILLING",
      "No billing account found. Please subscribe to a plan first.",
      400
    );
  }

  const session = await getStripe().billingPortal.sessions.create({
    customer: org.stripeCustomerId,
    return_url: `${req.nextUrl.origin}/app/settings`,
  });

  return apiSuccess({ portalUrl: session.url });
});
