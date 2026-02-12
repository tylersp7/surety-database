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
