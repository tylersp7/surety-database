import { NextRequest } from "next/server";
import { withAuth, apiError, apiSuccess } from "@/lib/api";
import { prisma } from "@/lib/db";
import { getStripe } from "@/lib/stripe";
import { BILLING_PLANS, TRIAL_DURATION_DAYS } from "@surety/shared";
import type { SubscriptionPlan } from "@surety/shared";

/**
 * POST /api/v1/billing/checkout
 * Creates a Stripe Checkout Session for the selected plan.
 * Body: { plan: "starter" | "professional" | "enterprise" }
 *
 * Note: Does NOT require verified org — allows unverified orgs to start trials.
 * Trial orgs can create report drafts but can't search (gated by withVerifiedOrg).
 */
export const POST = withAuth(async (req, { user }) => {
    const body = await req.json();
    const plan = body.plan as string;

    if (!plan || !(plan in BILLING_PLANS)) {
      return apiError("INVALID_PLAN", "Invalid subscription plan", 400);
    }

    const org = await prisma.organization.findUnique({
      where: { id: user.orgId },
      select: {
        id: true,
        legalName: true,
        stripeCustomerId: true,
        subscriptionStatus: true,
      },
    });

    if (!org) {
      return apiError("NOT_FOUND", "Organization not found", 404);
    }

    // If already subscribed, redirect to portal instead
    if (org.subscriptionStatus === "active" || org.subscriptionStatus === "trialing") {
      return apiError(
        "ALREADY_SUBSCRIBED",
        "Organization already has an active subscription. Use the billing portal to manage it.",
        409
      );
    }

    // Create or reuse Stripe customer
    let customerId = org.stripeCustomerId;
    if (!customerId) {
      const customer = await getStripe().customers.create({
        metadata: { orgId: org.id },
        name: org.legalName,
      });
      customerId = customer.id;
      await prisma.organization.update({
        where: { id: org.id },
        data: { stripeCustomerId: customerId },
      });
    }

    // Create checkout session
    const planConfig = BILLING_PLANS[plan as keyof typeof BILLING_PLANS];
    const session = await getStripe().checkout.sessions.create({
      customer: customerId,
      mode: "subscription",
      line_items: [
        {
          price_data: {
            currency: "usd",
            recurring: { interval: "month" },
            unit_amount: planConfig.priceMonthly,
            product_data: {
              name: `Surety Registry — ${planConfig.name}`,
              description: planConfig.features.join(", "),
            },
          },
          quantity: 1,
        },
      ],
      subscription_data: {
        trial_period_days: TRIAL_DURATION_DAYS,
        metadata: { orgId: org.id, plan },
      },
      success_url: `${req.nextUrl.origin}/app?billing=success`,
      cancel_url: `${req.nextUrl.origin}/app/onboarding?step=plan`,
    });

    // Track onboarding progress
    await prisma.organization.update({
      where: { id: org.id },
      data: { onboardingStep: "plan_selected" },
    });

    return apiSuccess({ checkoutUrl: session.url });
});
