import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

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
