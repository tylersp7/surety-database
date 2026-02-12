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
import { AuditQuerySchema } from "@surety/shared";

/**
 * GET /api/v1/audit — Paginated audit log for the current org.
 * org_admin or compliance only.
 */
export const GET = withAuth(
  withVerifiedOrg(
    withRoles("org_admin", "compliance")(async (req, { user }) => {
      const query = parseQuery(req, AuditQuerySchema);

      const where: Record<string, unknown> = {
        orgId: user.orgId,
      };

      if (query.action) where.action = query.action;
      if (query.userId) where.userId = query.userId;
      if (query.startDate || query.endDate) {
        where.createdAt = {
          ...(query.startDate ? { gte: new Date(query.startDate) } : {}),
          ...(query.endDate ? { lte: new Date(query.endDate) } : {}),
        };
      }

      const [logs, total] = await Promise.all([
        prisma.auditLog.findMany({
          where,
          orderBy: { createdAt: "desc" },
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
          include: {
            user: { select: { id: true, fullName: true, email: true } },
          },
        }),
        prisma.auditLog.count({ where }),
      ]);

      return apiSuccess({
        data: logs,
        pagination: {
          total,
          page: query.page,
          pageSize: query.pageSize,
          totalPages: Math.ceil(total / query.pageSize),
        },
      });
    })
  )
);
