import { describe, it, expect } from "vitest";
import {
  CreateReportSchema,
  MatchFeedbackSchema,
  SearchPrincipalsSchema,
  PrincipalAssociateSchema,
} from "../schemas/index.js";
import {
  normalizePrincipalName,
  normalizePhoneNumber,
  normalizeFein,
} from "../utils/normalize-name.js";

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
      "contract_subdivision",
      "commercial_license_permit",
      "commercial_maintenance_warranty",
      "commercial_supply",
      "commercial_public_official",
      "commercial_court_judicial",
      "commercial_probate_fiduciary",
      "commercial_erisa_fidelity",
      "commercial_environmental",
      "commercial_customs_tax",
      "commercial_motor_vehicle_dealer",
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
      "claim_filed",
      "settlement",
      "voluntary_surrender",
      "indemnity_demand",
      "material_misrepresentation",
      "regulatory_action",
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

  // --- SSN last four (new) ---

  it("accepts a report with valid SSN last four", () => {
    const result = CreateReportSchema.safeParse(
      validReport({
        principal: {
          principalType: "business",
          canonicalName: "Acme Construction LLC",
          ssnLastFour: "1234",
        },
      })
    );
    expect(result.success).toBe(true);
  });

  it("rejects SSN last four with fewer than 4 digits", () => {
    const result = CreateReportSchema.safeParse(
      validReport({
        principal: {
          principalType: "business",
          canonicalName: "Acme Construction LLC",
          ssnLastFour: "123",
        },
      })
    );
    expect(result.success).toBe(false);
  });

  it("rejects SSN last four with letters", () => {
    const result = CreateReportSchema.safeParse(
      validReport({
        principal: {
          principalType: "business",
          canonicalName: "Acme Construction LLC",
          ssnLastFour: "12ab",
        },
      })
    );
    expect(result.success).toBe(false);
  });

  it("requires SSN last four for individual principals", () => {
    const result = CreateReportSchema.safeParse(
      validReport({
        principal: {
          principalType: "individual",
          canonicalName: "John Smith",
        },
      })
    );
    expect(result.success).toBe(false);
  });

  it("accepts individual principal with SSN last four", () => {
    const result = CreateReportSchema.safeParse(
      validReport({
        principal: {
          principalType: "individual",
          canonicalName: "John Smith",
          ssnLastFour: "5678",
        },
      })
    );
    expect(result.success).toBe(true);
  });

  // --- FEIN (new) ---

  it("accepts a valid FEIN with hyphen", () => {
    const result = CreateReportSchema.safeParse(
      validReport({
        principal: {
          principalType: "business",
          canonicalName: "Acme Construction LLC",
          fein: "12-3456789",
        },
      })
    );
    expect(result.success).toBe(true);
  });

  it("accepts a valid FEIN without hyphen", () => {
    const result = CreateReportSchema.safeParse(
      validReport({
        principal: {
          principalType: "business",
          canonicalName: "Acme Construction LLC",
          fein: "123456789",
        },
      })
    );
    expect(result.success).toBe(true);
  });

  it("rejects an invalid FEIN", () => {
    const result = CreateReportSchema.safeParse(
      validReport({
        principal: {
          principalType: "business",
          canonicalName: "Acme Construction LLC",
          fein: "12-345",
        },
      })
    );
    expect(result.success).toBe(false);
  });

  // --- associates (new) ---

  it("accepts a report with associates", () => {
    const result = CreateReportSchema.safeParse(
      validReport({
        principal: {
          principalType: "business",
          canonicalName: "Acme Construction LLC",
          associates: [
            { name: "Jane Smith", relationship: "spouse" },
            { name: "Bob Jones", relationship: "partner", ssnLastFour: "9999" },
          ],
        },
      })
    );
    expect(result.success).toBe(true);
  });

  it("rejects an associate with invalid relationship", () => {
    const result = CreateReportSchema.safeParse(
      validReport({
        principal: {
          principalType: "business",
          canonicalName: "Acme Construction LLC",
          associates: [
            { name: "Jane Smith", relationship: "cousin" },
          ],
        },
      })
    );
    expect(result.success).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// PrincipalAssociateSchema
// ---------------------------------------------------------------------------

describe("PrincipalAssociateSchema", () => {
  it("accepts a valid associate", () => {
    const result = PrincipalAssociateSchema.safeParse({
      name: "Jane Smith",
      relationship: "spouse",
    });
    expect(result.success).toBe(true);
  });

  it("accepts all valid relationship types", () => {
    const relationships = [
      "owner", "spouse", "partner", "officer",
      "registered_agent", "guarantor", "director",
    ];
    for (const rel of relationships) {
      const result = PrincipalAssociateSchema.safeParse({
        name: "Test Person",
        relationship: rel,
      });
      expect(result.success, `relationship "${rel}" should be valid`).toBe(true);
    }
  });

  it("accepts associate with optional SSN last four", () => {
    const result = PrincipalAssociateSchema.safeParse({
      name: "Jane Smith",
      relationship: "owner",
      ssnLastFour: "4321",
    });
    expect(result.success).toBe(true);
  });

  it("rejects associate SSN that is not 4 digits", () => {
    const result = PrincipalAssociateSchema.safeParse({
      name: "Jane Smith",
      relationship: "owner",
      ssnLastFour: "43210",
    });
    expect(result.success).toBe(false);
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

  // --- new search signals ---

  it("accepts search with SSN last four", () => {
    const result = SearchPrincipalsSchema.safeParse({
      query: "john smith",
      ssnLastFour: "1234",
    });
    expect(result.success).toBe(true);
  });

  it("rejects SSN last four with wrong format in search", () => {
    const result = SearchPrincipalsSchema.safeParse({
      query: "john smith",
      ssnLastFour: "12345",
    });
    expect(result.success).toBe(false);
  });

  it("accepts search with FEIN", () => {
    const result = SearchPrincipalsSchema.safeParse({
      query: "acme",
      fein: "12-3456789",
    });
    expect(result.success).toBe(true);
  });

  it("accepts search with phone number", () => {
    const result = SearchPrincipalsSchema.safeParse({
      query: "acme",
      phoneNumber: "(555) 123-4567",
    });
    expect(result.success).toBe(true);
  });

  it("accepts search with all signals combined", () => {
    const result = SearchPrincipalsSchema.safeParse({
      query: "john smith",
      state: "TX",
      licenseNumber: "TX-12345",
      ssnLastFour: "5678",
      fein: "12-3456789",
      phoneNumber: "5551234567",
    });
    expect(result.success).toBe(true);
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

  // --- generational suffixes (new) ---

  it("strips JR suffix", () => {
    expect(normalizePrincipalName("John Smith Jr")).toBe("JOHN SMITH");
  });

  it("strips SR suffix", () => {
    expect(normalizePrincipalName("John Smith Sr")).toBe("JOHN SMITH");
  });

  it("strips III suffix", () => {
    expect(normalizePrincipalName("John Smith III")).toBe("JOHN SMITH");
  });

  it("strips JUNIOR suffix", () => {
    expect(normalizePrincipalName("John Smith Junior")).toBe("JOHN SMITH");
  });

  it("strips JR with period (punctuation removed first)", () => {
    expect(normalizePrincipalName("John Smith Jr.")).toBe("JOHN SMITH");
  });
});

// ---------------------------------------------------------------------------
// normalizePhoneNumber
// ---------------------------------------------------------------------------

describe("normalizePhoneNumber", () => {
  it("strips formatting from phone number", () => {
    expect(normalizePhoneNumber("(555) 123-4567")).toBe("5551234567");
  });

  it("strips country code 1 from 11-digit number", () => {
    expect(normalizePhoneNumber("1-555-123-4567")).toBe("5551234567");
  });

  it("keeps 10-digit number as-is", () => {
    expect(normalizePhoneNumber("5551234567")).toBe("5551234567");
  });

  it("handles dots as separators", () => {
    expect(normalizePhoneNumber("555.123.4567")).toBe("5551234567");
  });

  it("handles spaces as separators", () => {
    expect(normalizePhoneNumber("555 123 4567")).toBe("5551234567");
  });
});

// ---------------------------------------------------------------------------
// normalizeFein
// ---------------------------------------------------------------------------

describe("normalizeFein", () => {
  it("strips hyphens from FEIN", () => {
    expect(normalizeFein("12-3456789")).toBe("123456789");
  });

  it("strips spaces from FEIN", () => {
    expect(normalizeFein("12 3456789")).toBe("123456789");
  });

  it("passes through clean FEIN", () => {
    expect(normalizeFein("123456789")).toBe("123456789");
  });
});
