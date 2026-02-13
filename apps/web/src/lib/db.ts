import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import type { RequestUser } from "@surety/shared";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

function getPrismaClient(): PrismaClient {
  if (!globalForPrisma.prisma) {
    const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL! });
    globalForPrisma.prisma = new PrismaClient({ adapter });
  }
  return globalForPrisma.prisma;
}

export const prisma = new Proxy({} as PrismaClient, {
  get(_target, prop) {
    return (getPrismaClient() as unknown as Record<string | symbol, unknown>)[prop];
  },
});

/**
 * Execute a callback inside a transaction with RLS session variables set.
 *
 * This sets `app.user_id`, `app.org_id`, `app.org_verified`, and `app.user_role`
 * as session-local config values that the RLS policies read via helper functions.
 * The `true` flag in set_config makes them transaction-local.
 */
/**
 * Refresh the principal_report_summaries materialized view.
 * Fire-and-forget — staleness of a few seconds is acceptable.
 * Requires CONCURRENTLY-compatible unique index on the view.
 */
export function refreshReportSummaries() {
  prisma
    .$executeRawUnsafe(
      `REFRESH MATERIALIZED VIEW CONCURRENTLY principal_report_summaries`
    )
    .catch((err) => {
      console.error("[db] Failed to refresh materialized view:", err);
    });
}

export async function withRLS<T>(
  user: RequestUser,
  fn: (tx: PrismaClient) => Promise<T>
): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`
      SELECT
        set_config('app.user_id', ${user.userId}, true),
        set_config('app.org_id', ${user.orgId}, true),
        set_config('app.org_verified', ${String(user.orgVerified)}, true),
        set_config('app.user_role', ${user.role}, true)
    `;
    return fn(tx as unknown as PrismaClient);
  });
}
