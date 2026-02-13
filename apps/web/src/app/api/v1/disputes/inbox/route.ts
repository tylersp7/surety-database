import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import {
  withAuth,
  withVerifiedOrg,
  withRoles,
  apiSuccess,
  apiError,
  parseQuery,
} from "@/lib/api";
import { PaginationSchema } from "@surety/shared";

/**
 * GET /api/v1/disputes/inbox — Disputes for the current org's reports.
 * Compliance or org_admin only.
 */
export const GET = withAuth(
  withVerifiedOrg(
    withRoles("compliance", "org_admin")(async (req, { user }) => {
      const { page, pageSize } = parseQuery(req, PaginationSchema);

      // Find disputes tied to reports from this org
      const where = {
        report: { reportingOrgId: user.orgId },
      };

      const [disputes, total] = await Promise.all([
        prisma.dispute.findMany({
          where,
          orderBy: { createdAt: "desc" },
          skip: (page - 1) * pageSize,
          take: pageSize,
          include: {
            report: {
              select: {
                id: true,
                bondType: true,
                eventType: true,
                status: true,
                principal: {
                  select: { canonicalName: true, state: true },
                },
              },
            },
          },
        }),
        prisma.dispute.count({ where }),
      ]);

      return apiSuccess({
        disputes: disputes.map((d) => ({
          id: d.id,
          reportId: d.reportId,
          principalName: d.report?.principal?.canonicalName ?? "Unknown",
          disputantName: d.submitterName,
          disputantEmail: d.submitterEmail,
          reason: d.statement,
          status: d.status,
          resolutionNote: d.resolutionNote,
          createdAt: d.createdAt,
          updatedAt: d.updatedAt,
        })),
        total,
      });
    })
  )
);
