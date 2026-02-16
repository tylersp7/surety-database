import { withAuth, withPlatformAdmin, apiSuccess, apiError } from "@/lib/api";
import { prisma } from "@/lib/db";
import { createLogger } from "@/lib/logger";

/**
 * GET /api/v1/admin/metrics — System-wide metrics for platform admins.
 *
 * Returns aggregated counts for orgs, reports, searches, disputes, and subscriptions.
 */
export const GET = withAuth(
  withPlatformAdmin(async () => {
    try {
      const now = new Date();
      const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
      const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

      const [
        orgsByStatus,
        orgsByOnboarding,
        reportsByStatus,
        disputesByStatus,
        subscriptionsByPlan,
        searches24h,
        searches7d,
        searches30d,
      ] = await Promise.all([
        prisma.organization.groupBy({
          by: ["verificationStatus"],
          _count: true,
        }),
        prisma.organization.groupBy({
          by: ["onboardingStep"],
          _count: true,
        }),
        prisma.report.groupBy({
          by: ["status"],
          _count: true,
        }),
        prisma.dispute.groupBy({
          by: ["status"],
          _count: true,
        }),
        prisma.organization.groupBy({
          by: ["subscriptionPlan"],
          where: {
            subscriptionStatus: { in: ["active", "trialing"] },
            subscriptionPlan: { not: null },
          },
          _count: true,
        }),
        prisma.auditLog.count({
          where: { action: "search", createdAt: { gte: oneDayAgo } },
        }),
        prisma.auditLog.count({
          where: { action: "search", createdAt: { gte: sevenDaysAgo } },
        }),
        prisma.auditLog.count({
          where: { action: "search", createdAt: { gte: thirtyDaysAgo } },
        }),
      ]);

      return apiSuccess({
        orgs: {
          byVerificationStatus: Object.fromEntries(
            orgsByStatus.map((r) => [r.verificationStatus, r._count])
          ),
          byOnboardingStep: Object.fromEntries(
            orgsByOnboarding.map((r) => [r.onboardingStep, r._count])
          ),
        },
        reports: {
          byStatus: Object.fromEntries(
            reportsByStatus.map((r) => [r.status, r._count])
          ),
        },
        disputes: {
          byStatus: Object.fromEntries(
            disputesByStatus.map((r) => [r.status, r._count])
          ),
        },
        subscriptions: {
          byPlan: Object.fromEntries(
            subscriptionsByPlan.map((r) => [r.subscriptionPlan, r._count])
          ),
        },
        searches: {
          last24h: searches24h,
          last7d: searches7d,
          last30d: searches30d,
        },
      });
    } catch (err) {
      createLogger("admin/metrics").error("Failed to fetch metrics", err instanceof Error ? err : undefined);
      return apiError("INTERNAL_ERROR", "Failed to fetch metrics", 500);
    }
  })
);
