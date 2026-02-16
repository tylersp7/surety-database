import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { sendNotification } from "@/lib/notify";
import { createLogger } from "@/lib/logger";

const STALE_DAYS = 90;

/**
 * GET /api/v1/cron/stale-drafts
 *
 * Finds reports that have been in draft status for > 90 days.
 * Sends notification to the reporter. Should run daily.
 * Protected by CRON_SECRET.
 */
export async function GET(req: NextRequest) {
  const authHeader = req.headers.get("authorization");
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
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

    return NextResponse.json({ notified });
  } catch (err) {
    createLogger("cron/stale-drafts", req).error("Failed to process stale drafts", err instanceof Error ? err : undefined);
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}
