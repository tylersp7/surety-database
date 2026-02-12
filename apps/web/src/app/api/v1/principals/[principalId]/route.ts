import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { withAuth, withVerifiedOrg, apiSuccess, apiError } from "@/lib/api";
import { logAudit } from "@/lib/audit";

/**
 * GET /api/v1/principals/:principalId — Principal detail with identifiers and aliases.
 */
export const GET = withAuth(
  withVerifiedOrg(async (req, { user, params }) => {
    const { principalId } = await params;

    const principal = await prisma.principal.findUnique({
      where: { id: principalId },
      include: {
        identifiers: true,
        aliases: true,
        reports: {
          where: { status: { in: ["published", "amended"] } },
          orderBy: { eventDate: "desc" },
          select: {
            id: true,
            bondType: true,
            eventType: true,
            jurisdictionState: true,
            eventDate: true,
            bondAmountCents: true,
            claimPaidCents: true,
            status: true,
            publishedAt: true,
          },
        },
      },
    });

    if (!principal) {
      return apiError("NOT_FOUND", "Principal not found", 404);
    }

    logAudit(user, "view_principal", req, { principalId });

    return apiSuccess(principal);
  })
);
