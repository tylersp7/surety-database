import { prisma } from "@/lib/db";
import { sendNotification } from "@/lib/notify";
import { withCronLogging } from "@/lib/cron";

/**
 * GET /api/v1/cron/trial-expiring
 *
 * Finds orgs with trials expiring within 3 days and sends notification.
 * Runs daily.
 */
export const GET = withCronLogging("trial-expiring", async () => {
  const now = new Date();
  const threeDaysFromNow = new Date(
    now.getTime() + 3 * 24 * 60 * 60 * 1000
  );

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

  return { notified };
});
