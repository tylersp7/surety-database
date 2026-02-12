import { describe, it, expect } from "vitest";
import { serializeReport } from "@/lib/serialize";

describe("serializeReport", () => {
  it("converts BigInt fields to Number", () => {
    const report = {
      bondAmountCents: BigInt(500_000_00),
      claimPaidCents: BigInt(100_000_00),
      outstandingBalanceCents: BigInt(400_000_00),
    };

    const result = serializeReport(report);

    expect(result.bondAmountCents).toBe(500_000_00);
    expect(result.claimPaidCents).toBe(100_000_00);
    expect(result.outstandingBalanceCents).toBe(400_000_00);

    // Ensure they are plain numbers, not BigInts
    expect(typeof result.bondAmountCents).toBe("number");
    expect(typeof result.claimPaidCents).toBe("number");
    expect(typeof result.outstandingBalanceCents).toBe("number");
  });

  it("handles null values correctly", () => {
    const report = {
      bondAmountCents: null,
      claimPaidCents: null,
      outstandingBalanceCents: null,
    };

    const result = serializeReport(report);

    expect(result.bondAmountCents).toBeNull();
    expect(result.claimPaidCents).toBeNull();
    expect(result.outstandingBalanceCents).toBeNull();
  });

  it("preserves other fields unchanged", () => {
    const report = {
      id: "rpt_abc123",
      status: "published",
      bondAmountCents: BigInt(250_000_00),
      claimPaidCents: BigInt(50_000_00),
      outstandingBalanceCents: BigInt(200_000_00),
      createdAt: new Date("2025-01-15T00:00:00Z"),
      principalName: "Acme Construction LLC",
    };

    const result = serializeReport(report);

    expect(result.id).toBe("rpt_abc123");
    expect(result.status).toBe("published");
    expect(result.createdAt).toEqual(new Date("2025-01-15T00:00:00Z"));
    expect(result.principalName).toBe("Acme Construction LLC");
  });

  it("works with partial objects (only some BigInt fields present)", () => {
    // Only bondAmountCents provided; others are undefined
    const report = {
      bondAmountCents: BigInt(750_000_00),
    } as {
      bondAmountCents: bigint;
      claimPaidCents?: bigint | null;
      outstandingBalanceCents?: bigint | null;
    };

    const result = serializeReport(report);

    expect(result.bondAmountCents).toBe(750_000_00);
    expect(typeof result.bondAmountCents).toBe("number");
    // undefined is falsy, so the ternary returns null for missing fields
    expect(result.claimPaidCents).toBeNull();
    expect(result.outstandingBalanceCents).toBeNull();
  });

  it("handles a mix of BigInt, null, and undefined fields", () => {
    const report = {
      bondAmountCents: BigInt(1_000_00),
      claimPaidCents: null,
      // outstandingBalanceCents intentionally omitted
    } as {
      bondAmountCents: bigint;
      claimPaidCents: null;
      outstandingBalanceCents?: bigint | null;
    };

    const result = serializeReport(report);

    expect(result.bondAmountCents).toBe(1_000_00);
    expect(typeof result.bondAmountCents).toBe("number");
    expect(result.claimPaidCents).toBeNull();
    expect(result.outstandingBalanceCents).toBeNull();
  });
});
