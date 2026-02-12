/**
 * Format cents (bigint) as a dollar string.
 * 5000000n → "$50,000.00"
 */
export function formatCents(cents: bigint | number): string {
  const n = Number(cents);
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(n / 100);
}

/**
 * Parse a dollar amount string to cents.
 * "$50,000.00" → 5000000
 */
export function parseDollarsToCents(dollars: string | number): number {
  const n = typeof dollars === "string" ? parseFloat(dollars.replace(/[^0-9.-]/g, "")) : dollars;
  return Math.round(n * 100);
}
