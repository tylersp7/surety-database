import { describe, it, expect } from "vitest";
import {
  CreateReportSchema,
  MatchFeedbackSchema,
  SearchPrincipalsSchema,
} from "../schemas/index.js";
import { normalizePrincipalName } from "../utils/normalize-name.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Minimal valid CreateReport payload */
function validReport(overrides: Record<string, unknown> = {}) {
  return {
    principal: {
      principalType: "business",
      canonicalName: "Acme Construction LLC",
    },
    bondType: "contract_performance",
    eventType: "paid_claim",
    jurisdictionState: "TX",
    eventDate: "2025-03-15",
    attestation: true,
    ...overrides,
  };
}

/** Minimal valid MatchFeedback payload */
function validFeedback(overrides: Record<string, unknown> = {}) {
  return {
    principalId: "d290f1ee-6c54-4b01-90e6-d701748f0851",
    searchQuery: "acme construction",
    matchTier: "strong",
    matchScore: 0.92,
    confirmed: true,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// CreateReportSchema
// ---------------------------------------------------------------------------

describe("CreateReportSchema", () => {
  it("accepts a fully valid report", () => {
    const result = CreateReportSchema.safeParse(validReport());
    expect(result.success).toBe(true);
  });

  it("accepts a report with all optional monetary fields", () => {
    const result = CreateReportSchema.safeParse(
      validReport({
        bondAmountCents: 10000000,
        claimPaidCents: 500000,
        outstandingBalanceCents: 200000,
        narrativeSummary: "Paid claim after default on public school project.",
        bondNumber: "SB-2025-00123",
        internalClaimId: "CLM-9876",
      })
    );
    expect(result.success).toBe(true);
  });

  // --- attestation ---

  it("rejects when attestation is false", () => {
    const result = CreateReportSchema.safeParse(
      validReport({ attestation: false })
    );
    expect(result.success).toBe(false);
  });

  it("rejects when attestation is missing", () => {
    const data = validReport();
    delete (data as Record<string, unknown>).attestation;
    const result = CreateReportSchema.safeParse(data);
    expect(result.success).toBe(false);
  });

  // --- bondType ---

  it("rejects an invalid bondType", () => {
    const result = CreateReportSchema.safeParse(
      validReport({ bondType: "fidelity" })
    );
    expect(result.success).toBe(false);
  });

  it("accepts every valid BondType value", () => {
    const types = [
      "contract_performance",
      "contract_payment",
      "contract_bid",
      "commercial_license_permit",
      "commercial_maintenance_warranty",
      "commercial_supply",
    ];
    for (const bt of types) {
      const result = CreateReportSchema.safeParse(
        validReport({ bondType: bt })
      );
      expect(result.success, `bondType "${bt}" should be valid`).toBe(true);
    }
  });

  // --- eventType ---

  it("rejects an invalid eventType", () => {
    const result = CreateReportSchema.safeParse(
      validReport({ eventType: "rumor" })
    );
    expect(result.success).toBe(false);
  });

  it("accepts every valid EventType value", () => {
    const types = [
      "paid_claim",
      "formal_default_takeover",
      "cancellation_for_cause",
      "unreimbursed_loss",
    ];
    for (const et of types) {
      const result = CreateReportSchema.safeParse(
        validReport({ eventType: et })
      );
      expect(result.success, `eventType "${et}" should be valid`).toBe(true);
    }
  });

  // --- jurisdictionState ---

  it("rejects jurisdictionState that is not exactly 2 characters", () => {
    expect(
      CreateReportSchema.safeParse(validReport({ jurisdictionState: "Texas" }))
        .success
    ).toBe(false);
    expect(
      CreateReportSchema.safeParse(validReport({ jurisdictionState: "T" }))
        .success
    ).toBe(false);
    expect(
      CreateReportSchema.safeParse(validReport({ jurisdictionState: "" }))
        .success
    ).toBe(false);
  });

  // --- eventDate ---

  it("rejects an invalid eventDate format", () => {
    expect(
      CreateReportSchema.safeParse(validReport({ eventDate: "March 15, 2025" }))
        .success
    ).toBe(false);
    expect(
      CreateReportSchema.safeParse(validReport({ eventDate: "15/03/2025" }))
        .success
    ).toBe(false);
    expect(
      CreateReportSchema.safeParse(validReport({ eventDate: "" })).success
    ).toBe(false);
  });

  it("accepts a valid ISO-8601 date string", () => {
    const result = CreateReportSchema.safeParse(
      validReport({ eventDate: "2024-12-31" })
    );
    expect(result.success).toBe(true);
  });

  // --- monetary fields ---

  it("rejects negative monetary values", () => {
    expect(
      CreateReportSchema.safeParse(validReport({ bondAmountCents: -1 })).success
    ).toBe(false);
    expect(
      CreateReportSchema.safeParse(validReport({ claimPaidCents: -100 }))
        .success
    ).toBe(false);
    expect(
      CreateReportSchema.safeParse(
        validReport({ outstandingBalanceCents: -50 })
      ).success
    ).toBe(false);
  });

  it("rejects non-integer monetary values", () => {
    expect(
      CreateReportSchema.safeParse(validReport({ bondAmountCents: 100.5 }))
        .success
    ).toBe(false);
  });

  // --- principal nested validation ---

  it("rejects when principal is missing", () => {
    const data = validReport();
    delete (data as Record<string, unknown>).principal;
    const result = CreateReportSchema.safeParse(data);
    expect(result.success).toBe(false);
  });

  it("rejects when principal.canonicalName is empty", () => {
    const result = CreateReportSchema.safeParse(
      validReport({
        principal: { principalType: "business", canonicalName: "" },
      })
    );
    expect(result.success).toBe(false);
  });

  // --- narrative length ---

  it("rejects a narrative exceeding 2000 characters", () => {
    const result = CreateReportSchema.safeParse(
      validReport({ narrativeSummary: "x".repeat(2001) })
    );
    expect(result.success).toBe(false);
  });

  it("accepts a narrative at exactly 2000 characters", () => {
    const result = CreateReportSchema.safeParse(
      validReport({ narrativeSummary: "x".repeat(2000) })
    );
    expect(result.success).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// MatchFeedbackSchema
// ---------------------------------------------------------------------------

describe("MatchFeedbackSchema", () => {
  it("accepts valid feedback", () => {
    const result = MatchFeedbackSchema.safeParse(validFeedback());
    expect(result.success).toBe(true);
  });

  // --- principalId ---

  it("rejects a non-UUID principalId", () => {
    expect(
      MatchFeedbackSchema.safeParse(validFeedback({ principalId: "not-a-uuid" }))
        .success
    ).toBe(false);
  });

  it("rejects a missing principalId", () => {
    const data = validFeedback();
    delete (data as Record<string, unknown>).principalId;
    expect(MatchFeedbackSchema.safeParse(data).success).toBe(false);
  });

  // --- matchTier ---

  it("accepts every valid matchTier", () => {
    for (const tier of ["deterministic", "strong", "fuzzy"] as const) {
      const result = MatchFeedbackSchema.safeParse(
        validFeedback({ matchTier: tier })
      );
      expect(result.success, `matchTier "${tier}" should be valid`).toBe(true);
    }
  });

  it("rejects an invalid matchTier", () => {
    expect(
      MatchFeedbackSchema.safeParse(validFeedback({ matchTier: "approximate" }))
        .success
    ).toBe(false);
  });

  // --- matchScore ---

  it("rejects matchScore below 0", () => {
    expect(
      MatchFeedbackSchema.safeParse(validFeedback({ matchScore: -0.01 }))
        .success
    ).toBe(false);
  });

  it("rejects matchScore above 1", () => {
    expect(
      MatchFeedbackSchema.safeParse(validFeedback({ matchScore: 1.01 }))
        .success
    ).toBe(false);
  });

  it("accepts boundary matchScore 0", () => {
    expect(
      MatchFeedbackSchema.safeParse(validFeedback({ matchScore: 0 })).success
    ).toBe(true);
  });

  it("accepts boundary matchScore 1", () => {
    expect(
      MatchFeedbackSchema.safeParse(validFeedback({ matchScore: 1 })).success
    ).toBe(true);
  });

  // --- confirmed ---

  it("rejects when confirmed is missing", () => {
    const data = validFeedback();
    delete (data as Record<string, unknown>).confirmed;
    expect(MatchFeedbackSchema.safeParse(data).success).toBe(false);
  });

  it("rejects a non-boolean confirmed", () => {
    expect(
      MatchFeedbackSchema.safeParse(validFeedback({ confirmed: "yes" }))
        .success
    ).toBe(false);
  });

  it("accepts confirmed: false", () => {
    expect(
      MatchFeedbackSchema.safeParse(validFeedback({ confirmed: false }))
        .success
    ).toBe(true);
  });

  // --- searchQuery ---

  it("rejects an empty searchQuery", () => {
    expect(
      MatchFeedbackSchema.safeParse(validFeedback({ searchQuery: "" })).success
    ).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// SearchPrincipalsSchema
// ---------------------------------------------------------------------------

describe("SearchPrincipalsSchema", () => {
  it("accepts a search with just a query", () => {
    const result = SearchPrincipalsSchema.safeParse({ query: "acme" });
    expect(result.success).toBe(true);
  });

  it("accepts a search with query and licenseNumber", () => {
    const result = SearchPrincipalsSchema.safeParse({
      query: "acme",
      licenseNumber: "CA-12345",
    });
    expect(result.success).toBe(true);
  });

  it("accepts a search with query and state filter", () => {
    const result = SearchPrincipalsSchema.safeParse({
      query: "acme",
      state: "TX",
    });
    expect(result.success).toBe(true);
  });

  it("rejects when query is missing", () => {
    const result = SearchPrincipalsSchema.safeParse({
      licenseNumber: "CA-12345",
    });
    expect(result.success).toBe(false);
  });

  it("rejects when query is empty string", () => {
    const result = SearchPrincipalsSchema.safeParse({ query: "" });
    expect(result.success).toBe(false);
  });

  it("rejects a state that is not exactly 2 characters", () => {
    expect(
      SearchPrincipalsSchema.safeParse({ query: "acme", state: "Texas" })
        .success
    ).toBe(false);
  });

  it("applies default pagination when not provided", () => {
    const result = SearchPrincipalsSchema.safeParse({ query: "acme" });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.page).toBe(1);
      expect(result.data.pageSize).toBe(20);
    }
  });

  it("respects custom pagination", () => {
    const result = SearchPrincipalsSchema.safeParse({
      query: "acme",
      page: 3,
      pageSize: 50,
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.page).toBe(3);
      expect(result.data.pageSize).toBe(50);
    }
  });

  it("rejects pageSize above MAX_PAGE_SIZE (100)", () => {
    const result = SearchPrincipalsSchema.safeParse({
      query: "acme",
      pageSize: 101,
    });
    expect(result.success).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// normalizePrincipalName
// ---------------------------------------------------------------------------

describe("normalizePrincipalName", () => {
  it("converts to uppercase", () => {
    expect(normalizePrincipalName("acme construction")).toBe(
      "ACME CONSTRUCTION"
    );
  });

  it("replaces & with AND", () => {
    expect(normalizePrincipalName("Smith & Sons")).toBe("SMITH AND SONS");
  });

  it("strips LLC suffix", () => {
    expect(normalizePrincipalName("Acme Construction LLC")).toBe(
      "ACME CONSTRUCTION"
    );
  });

  it("strips INC suffix", () => {
    expect(normalizePrincipalName("Acme Corp Inc")).toBe("ACME");
  });

  it("strips CORP suffix", () => {
    expect(normalizePrincipalName("Acme Corp")).toBe("ACME");
  });

  it("strips CORPORATION suffix", () => {
    expect(normalizePrincipalName("Acme Corporation")).toBe("ACME");
  });

  it("strips LTD suffix", () => {
    expect(normalizePrincipalName("Acme Ltd")).toBe("ACME");
  });

  it("strips COMPANY suffix", () => {
    expect(normalizePrincipalName("Acme Company")).toBe("ACME");
  });

  it("strips multiple stacked suffixes", () => {
    // e.g. "Acme LLC Co" → "ACME" (strips CO, then LLC)
    expect(normalizePrincipalName("Acme LLC Co")).toBe("ACME");
  });

  it("strips punctuation (periods, commas, apostrophes)", () => {
    expect(normalizePrincipalName("O'Brien & Co., Inc.")).toBe(
      "OBRIEN AND"
    );
  });

  it("collapses extra whitespace", () => {
    expect(normalizePrincipalName("  Acme   Construction   LLC  ")).toBe(
      "ACME CONSTRUCTION"
    );
  });

  it("handles an ampersand surrounded by no spaces", () => {
    expect(normalizePrincipalName("Smith&Sons")).toBe("SMITH AND SONS");
  });

  it("preserves hyphens in names", () => {
    expect(normalizePrincipalName("Smith-Jones Construction")).toBe(
      "SMITH-JONES CONSTRUCTION"
    );
  });

  it("handles already-uppercase input", () => {
    expect(normalizePrincipalName("ACME CONSTRUCTION LLC")).toBe(
      "ACME CONSTRUCTION"
    );
  });

  it("handles an empty string", () => {
    expect(normalizePrincipalName("")).toBe("");
  });
});
