import { prisma } from "./db";
import type { AuditAction, RequestUser } from "@surety/shared";
import { NextRequest } from "next/server";
import { getSupabase } from "./supabase";

const AUDIT_BUCKET = "audit-logs";

/**
 * Fire-and-forget audit log entry.
 * Writes to Postgres, then mirrors to Supabase Storage (WORM) for tamper-evidence.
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
  const timestamp = new Date().toISOString();

  const entry = {
    orgId: user.orgId,
    userId: user.userId,
    action,
    metadata: metadata ? JSON.parse(JSON.stringify(metadata)) : undefined,
    ip,
    userAgent,
    timestamp,
  };

  // 1. Write to Postgres (primary)
  prisma.auditLog
    .create({ data: entry })
    .then(() => {
      // 2. Mirror to Supabase Storage (WORM) after Postgres succeeds
      mirrorToStorage(entry);
    })
    .catch((err) => {
      console.error("[audit] Failed to write audit log:", err);
    });
}

/**
 * Write a single audit entry as a unique JSON file in Supabase Storage.
 * Path: audit-logs/{YYYY}/{MM}/{DD}/{orgId}/{uuid}.json
 *
 * Each entry is its own immutable file — no overwrites, no conflicts.
 * The bucket should be configured with immutability/retention policies.
 */
function mirrorToStorage(entry: Record<string, unknown>) {
  try {
    const supabase = getSupabase();
    const date = new Date();
    const yyyy = date.getUTCFullYear();
    const mm = String(date.getUTCMonth() + 1).padStart(2, "0");
    const dd = String(date.getUTCDate()).padStart(2, "0");
    const id = crypto.randomUUID();
    const path = `${yyyy}/${mm}/${dd}/${entry.orgId}/${id}.json`;
    const body = JSON.stringify(entry) + "\n";

    supabase.storage
      .from(AUDIT_BUCKET)
      .upload(path, body, {
        contentType: "application/json",
      })
      .then(({ error }) => {
        if (error) {
          console.error("[audit-worm] Storage mirror failed:", error.message);
        }
      });
  } catch (err) {
    console.error("[audit-worm] Mirror error:", err);
  }
}
