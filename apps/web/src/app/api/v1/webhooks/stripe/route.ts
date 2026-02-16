import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getStripe } from "@/lib/stripe";
import type Stripe from "stripe";
import { createLogger } from "@/lib/logger";

/**
 * POST /api/v1/webhooks/stripe
 * Handles Stripe webhook events for subscription lifecycle.
 * Must receive raw body for signature verification.
 */
export async function POST(req: NextRequest) {
  const body = await req.text();
  const sig = req.headers.get("stripe-signature");

  if (!sig || !process.env.STRIPE_WEBHOOK_SECRET) {
    return NextResponse.json(
      { error: { code: "INVALID_SIGNATURE", message: "Missing signature" } },
      { status: 400 }
    );
  }

  let event: Stripe.Event;
  try {
    event = getStripe().webhooks.constructEvent(
      body,
      sig,
      process.env.STRIPE_WEBHOOK_SECRET
    );
  } catch {
    return NextResponse.json(
      { error: { code: "INVALID_SIGNATURE", message: "Invalid signature" } },
      { status: 400 }
    );
  }

  switch (event.type) {
    case "checkout.session.completed": {
      const session = event.data.object as Stripe.Checkout.Session;
      const orgId = session.subscription
        ? (
            await getStripe().subscriptions.retrieve(session.subscription as string)
          ).metadata.orgId
        : session.metadata?.orgId;

      if (orgId && session.subscription) {
        const sub = await getStripe().subscriptions.retrieve(
          session.subscription as string
        );
        await prisma.organization.update({
          where: { id: orgId },
          data: {
            stripeSubscriptionId: sub.id,
            subscriptionStatus: mapStatus(sub.status),
            subscriptionPlan: (sub.metadata.plan as "starter" | "professional" | "enterprise") ?? "starter",
            trialEndsAt: sub.trial_end
              ? new Date(sub.trial_end * 1000)
              : null,
            onboardingStep: "active",
          },
        });
      }
      break;
    }

    case "customer.subscription.updated": {
      const sub = event.data.object as Stripe.Subscription;
      const orgId = sub.metadata.orgId;
      if (orgId) {
        await prisma.organization.update({
          where: { id: orgId },
          data: {
            subscriptionStatus: mapStatus(sub.status),
            subscriptionPlan: (sub.metadata.plan as "starter" | "professional" | "enterprise") ?? undefined,
            trialEndsAt: sub.trial_end
              ? new Date(sub.trial_end * 1000)
              : null,
          },
        });
      }
      break;
    }

    case "customer.subscription.deleted": {
      const sub = event.data.object as Stripe.Subscription;
      const orgId = sub.metadata.orgId;
      if (orgId) {
        await prisma.organization.update({
          where: { id: orgId },
          data: {
            subscriptionStatus: "canceled",
            stripeSubscriptionId: null,
          },
        });
      }
      break;
    }

    case "invoice.payment_failed": {
      const invoice = event.data.object as Stripe.Invoice;
      const customerId =
        typeof invoice.customer === "string"
          ? invoice.customer
          : invoice.customer?.id;
      if (customerId) {
        const org = await prisma.organization.findFirst({
          where: { stripeCustomerId: customerId },
          select: { id: true },
        });
        await prisma.organization.updateMany({
          where: { stripeCustomerId: customerId },
          data: { subscriptionStatus: "past_due" },
        });
        // Audit log payment failure as a system-level event
        if (org) {
          prisma.auditLog
            .create({
              data: {
                orgId: org.id,
                action: "payment_failed",
                metadata: JSON.parse(JSON.stringify({
                  invoiceId: invoice.id,
                  amountDue: invoice.amount_due,
                  currency: invoice.currency,
                  attemptCount: invoice.attempt_count,
                })),
              },
            })
            .catch((err) => createLogger("webhooks/stripe", req).error("Audit log failed", err instanceof Error ? err : undefined));
        }
      }
      break;
    }
  }

  return NextResponse.json({ received: true });
}

function mapStatus(
  stripeStatus: string
): "trialing" | "active" | "past_due" | "canceled" | "unpaid" {
  switch (stripeStatus) {
    case "trialing":
      return "trialing";
    case "active":
      return "active";
    case "past_due":
      return "past_due";
    case "canceled":
    case "incomplete_expired":
      return "canceled";
    case "unpaid":
    case "incomplete":
      return "unpaid";
    default:
      return "canceled";
  }
}
