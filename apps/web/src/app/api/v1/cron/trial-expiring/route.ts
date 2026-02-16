import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { sendNotification } from "@/lib/notify";
import { createLogger } from "@/lib/logger";

/**
 * GET /api/v1/cron/trial-expiring
 *
 * Finds orgs with trials expiring within 3 days and sends notification.
 * Should run daily. Protected by CRON_SECRET.
 */
export async function GET(req: NextRequest) {
  const authHeader = req.headers.get("authorization");
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const now = new Date();
    const threeDaysFromNow = new Date(
      now.getTime() + 3 * 24 * 60 * 60 * 1000
    );

    // Find trialing orgs whose trial ends within 3 days but hasn't ended yet
    const expiringOrgs = await prisma.organization.findMany({
      where: {
        subscriptionStatus: "trialing",
        trialEndsAt: {
          gte: now,
          lte: threeDaysFromNow,
        },
      },
      select: {
        id: true,
        legalName: true,
        trialEndsAt: true,
      },
    });

    let notified = 0;
    for (const org of expiringOrgs) {
      sendNotification("trial_expiring", {
        orgId: org.id,
        orgName: org.legalName,
        trialEndsAt: org.trialEndsAt?.toISOString(),
      });
      notified++;
    }

    return NextResponse.json({ notified });
  } catch (err) {
    createLogger("cron/trial-expiring", req).error("Failed to process trial expiring notifications", err instanceof Error ? err : undefined);
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}
