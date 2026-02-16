import { prisma } from "@/lib/db";
import { sendNotification } from "@/lib/notify";
import { withCronLogging } from "@/lib/cron";

const STALE_DAYS = 90;

/**
 * GET /api/v1/cron/stale-drafts
 *
 * Finds reports that have been in draft status for > 90 days.
 * Sends notification to the reporter. Runs daily.
 */
export const GET = withCronLogging("stale-drafts", async () => {
  const cutoff = new Date(Date.now() - STALE_DAYS * 24 * 60 * 60 * 1000);

  const staleDrafts = await prisma.report.findMany({
    where: {
      status: "draft",
      createdAt: { lte: cutoff },
    },
    select: {
      id: true,
      createdAt: true,
      submittedById: true,
      reportingOrgId: true,
      principal: {
        select: { canonicalName: true },
      },
    },
    take: 50, // batch limit
  });

  let notified = 0;
  for (const draft of staleDrafts) {
    sendNotification("stale_draft", {
      reportId: draft.id,
      principalName: draft.principal.canonicalName,
      createdAt: draft.createdAt.toISOString(),
      reporterId: draft.submittedById,
      orgId: draft.reportingOrgId,
    });
    notified++;
  }

  return { notified };
});
