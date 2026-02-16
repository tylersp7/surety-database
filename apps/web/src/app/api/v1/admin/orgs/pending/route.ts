import { withAuth, withPlatformAdmin, apiSuccess, apiError } from "@/lib/api";
import { prisma } from "@/lib/db";
import { createLogger } from "@/lib/logger";

/**
 * GET /api/v1/admin/orgs/pending — List orgs awaiting verification.
 * Platform admin only.
 */
export const GET = withAuth(
  withPlatformAdmin(async () => {
    try {
      const orgs = await prisma.organization.findMany({
        where: { verificationStatus: "pending" },
        select: {
          id: true,
          legalName: true,
          dbaName: true,
          orgType: true,
          state: true,
          naicCode: true,
          npn: true,
          verificationNotes: true,
          onboardingStep: true,
          createdAt: true,
        },
        orderBy: { createdAt: "asc" },
      });

      return apiSuccess({ orgs, total: orgs.length });
    } catch (err) {
      createLogger("admin/orgs/pending").error("Failed to fetch pending orgs", err instanceof Error ? err : undefined);
      return apiError("INTERNAL_ERROR", "Failed to fetch pending orgs", 500);
    }
  })
);
