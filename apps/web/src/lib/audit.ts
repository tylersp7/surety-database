import { prisma } from "./db";
import type { AuditAction, RequestUser } from "@surety/shared";
import { NextRequest } from "next/server";

/**
 * Fire-and-forget audit log entry.
 * Does not block the response — errors are logged but swallowed.
 */
export function logAudit(
  user: RequestUser,
  action: AuditAction,
  req: NextRequest,
  metadata?: Record<string, unknown>
) {
  const ip = req.headers.get("x-forwarded-for") ?? req.headers.get("x-real-ip");
  const userAgent = req.headers.get("user-agent");

  // Fire and forget — don't await
  prisma.auditLog
    .create({
      data: {
        orgId: user.orgId,
        userId: user.userId,
        action,
        metadata: metadata ? JSON.parse(JSON.stringify(metadata)) : undefined,
        ip,
        userAgent,
      },
    })
    .catch((err) => {
      console.error("[audit] Failed to write audit log:", err);
    });
}
