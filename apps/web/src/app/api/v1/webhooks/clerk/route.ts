import { NextRequest, NextResponse } from "next/server";
import { Webhook } from "svix";
import { prisma } from "@/lib/db";

const webhookSecret = process.env.CLERK_WEBHOOK_SECRET;

/**
 * Clerk webhook handler — syncs Clerk user events to local DB.
 *
 * Events handled:
 * - user.created → upsert users row (requires org association via metadata)
 * - user.updated → sync email/name
 * - user.deleted → soft delete (is_active = false)
 */
export async function POST(req: NextRequest) {
  if (!webhookSecret) {
    console.error("[clerk-webhook] CLERK_WEBHOOK_SECRET not configured");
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
    case "user.created":
    case "user.updated": {
      const { id, email_addresses, first_name, last_name, public_metadata } = event.data;
      const primaryEmail = email_addresses?.[0]?.email_address;
      const fullName = [first_name, last_name].filter(Boolean).join(" ") || null;

      // org_id and role come from Clerk public metadata, set during org signup/invite
      const orgId = (public_metadata as Record<string, string>)?.org_id;
      const role = (public_metadata as Record<string, string>)?.role ?? "underwriter";

      if (!orgId) {
        // User doesn't have an org yet — skip until org signup flow sets metadata
        console.log(`[clerk-webhook] ${event.type}: user ${id} has no org_id in metadata, skipping`);
        return NextResponse.json({ received: true });
      }

      await prisma.user.upsert({
        where: { authSubject: id },
        create: {
          authSubject: id,
          orgId,
          email: primaryEmail ?? "",
          fullName,
          role: role as "org_admin" | "reporter" | "underwriter" | "compliance" | "api_client",
          isActive: true,
        },
        update: {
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
