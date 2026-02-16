import { NextRequest, NextResponse } from "next/server";
import { Webhook } from "svix";
import { prisma } from "@/lib/db";
import { createLogger } from "@/lib/logger";

const webhookSecret = process.env.CLERK_WEBHOOK_SECRET;

/**
 * Clerk webhook handler — syncs Clerk user events to local DB.
 *
 * Events handled:
 * - user.created → activate invited user or upsert new user
 * - user.updated → sync email/name
 * - user.deleted → soft delete (is_active = false)
 *
 * Invitation flow: when a user accepts a Clerk invitation, their
 * publicMetadata contains { userId, orgId, role, orgVerified } set
 * during the invitation. We match the pending user record by userId
 * and activate it with the real Clerk authSubject.
 */
export async function POST(req: NextRequest) {
  if (!webhookSecret) {
    createLogger("webhooks/clerk", req).error("CLERK_WEBHOOK_SECRET not configured");
    return NextResponse.json({ error: "Webhook not configured" }, { status: 500 });
  }

  // Get raw body and headers for svix verification
  const body = await req.text();
  const svixId = req.headers.get("svix-id");
  const svixTimestamp = req.headers.get("svix-timestamp");
  const svixSignature = req.headers.get("svix-signature");

  if (!svixId || !svixTimestamp || !svixSignature) {
    return NextResponse.json({ error: "Missing svix headers" }, { status: 400 });
  }

  // Verify signature
  const wh = new Webhook(webhookSecret);
  let event: ClerkWebhookEvent;
  try {
    event = wh.verify(body, {
      "svix-id": svixId,
      "svix-timestamp": svixTimestamp,
      "svix-signature": svixSignature,
    }) as ClerkWebhookEvent;
  } catch {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  switch (event.type) {
    case "user.created": {
      const { id, email_addresses, first_name, last_name, public_metadata } = event.data;
      const primaryEmail = email_addresses?.[0]?.email_address;
      const fullName = [first_name, last_name].filter(Boolean).join(" ") || null;

      // Metadata uses camelCase keys (set during invitation or org signup)
      const metadata = public_metadata as Record<string, string> | undefined;
      const pendingUserId = metadata?.userId;
      const orgId = metadata?.orgId;

      if (!orgId) {
        // User signed up without an org — no local record to create
        console.log(`[clerk-webhook] user.created: user ${id} has no orgId in metadata, skipping`);
        return NextResponse.json({ received: true });
      }

      if (pendingUserId) {
        // Invited user accepting invitation — activate their pending record
        await prisma.user.update({
          where: { id: pendingUserId },
          data: {
            authSubject: id,
            email: primaryEmail ?? undefined,
            fullName,
            isActive: true,
          },
        });
        console.log(`[clerk-webhook] user.created: activated invited user ${pendingUserId} (clerk: ${id})`);
      } else {
        // Fallback: upsert by authSubject (legacy flow or direct metadata set)
        const role = (metadata?.role ?? "underwriter") as
          "org_admin" | "reporter" | "underwriter" | "compliance" | "api_client";

        await prisma.user.upsert({
          where: { authSubject: id },
          create: {
            authSubject: id,
            orgId,
            email: primaryEmail ?? "",
            fullName,
            role,
            isActive: true,
          },
          update: {
            email: primaryEmail ?? undefined,
            fullName,
          },
        });
      }
      break;
    }

    case "user.updated": {
      const { id, email_addresses, first_name, last_name } = event.data;
      const primaryEmail = email_addresses?.[0]?.email_address;
      const fullName = [first_name, last_name].filter(Boolean).join(" ") || null;

      await prisma.user.updateMany({
        where: { authSubject: id },
        data: {
          email: primaryEmail ?? undefined,
          fullName,
        },
      });
      break;
    }

    case "user.deleted": {
      const { id } = event.data;
      if (id) {
        await prisma.user.updateMany({
          where: { authSubject: id },
          data: { isActive: false },
        });
      }
      break;
    }

    default:
      // Ignore unhandled event types
      break;
  }

  return NextResponse.json({ received: true });
}

// ─── Types ──────────────────────────────────────────────

interface ClerkWebhookEvent {
  type: string;
  data: {
    id: string;
    email_addresses?: { email_address: string }[];
    first_name?: string;
    last_name?: string;
    public_metadata?: Record<string, unknown>;
  };
}
