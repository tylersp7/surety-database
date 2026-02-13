/**
 * Convert an object with potential BigInt values to a plain JSON-safe object.
 * Used for Prisma Json fields (e.g. snapshotJson) where BigInt → number.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function bigIntSafeJson(obj: unknown): any {
  return JSON.parse(
    JSON.stringify(obj, (_key, value) =>
      typeof value === "bigint" ? Number(value) : value
    )
  );
}

/**
 * Serialize a report (or report-like object) for JSON responses.
 * Converts BigInt monetary fields to numbers.
 *
 * Safe for values up to Number.MAX_SAFE_INTEGER (~$90 trillion in cents).
 */
export function serializeReport<
  T extends {
    bondAmountCents?: bigint | null;
    claimPaidCents?: bigint | null;
    outstandingBalanceCents?: bigint | null;
  },
>(report: T) {
  return {
    ...report,
    bondAmountCents: report.bondAmountCents
      ? Number(report.bondAmountCents)
      : null,
    claimPaidCents: report.claimPaidCents
      ? Number(report.claimPaidCents)
      : null,
    outstandingBalanceCents: report.outstandingBalanceCents
      ? Number(report.outstandingBalanceCents)
      : null,
  };
}
