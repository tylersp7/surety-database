import { describe, it, expect } from "vitest";
import { FeinLookupSchema } from "../schemas/index.js";

// ---------------------------------------------------------------------------
// FeinLookupSchema
// ---------------------------------------------------------------------------

describe("FeinLookupSchema", () => {
  // ---- Valid FEIN formats ----

  it("accepts FEIN with dash (12-3456789)", () => {
    const result = FeinLookupSchema.safeParse({ fein: "12-3456789" });
    expect(result.success).toBe(true);
  });

  it("accepts FEIN without dash (123456789)", () => {
    const result = FeinLookupSchema.safeParse({ fein: "123456789" });
    expect(result.success).toBe(true);
  });

  // ---- Invalid FEIN formats ----

  it("rejects FEIN that is too short (12-345678)", () => {
    const result = FeinLookupSchema.safeParse({ fein: "12-345678" });
    expect(result.success).toBe(false);
  });

  it("rejects FEIN that is too long (12-34567890)", () => {
    const result = FeinLookupSchema.safeParse({ fein: "12-34567890" });
    expect(result.success).toBe(false);
  });

  it("rejects FEIN with letters (AB-CDEFGHI)", () => {
    const result = FeinLookupSchema.safeParse({ fein: "AB-CDEFGHI" });
    expect(result.success).toBe(false);
  });

  it("rejects empty string", () => {
    const result = FeinLookupSchema.safeParse({ fein: "" });
    expect(result.success).toBe(false);
  });

  it("rejects FEIN with dash in wrong position (123-456789)", () => {
    const result = FeinLookupSchema.safeParse({ fein: "123-456789" });
    expect(result.success).toBe(false);
  });

  // ---- Default values ----

  it("defaults validateExternal to false", () => {
    const result = FeinLookupSchema.parse({ fein: "123456789" });
    expect(result.validateExternal).toBe(false);
  });

  it("defaults enrichData to false", () => {
    const result = FeinLookupSchema.parse({ fein: "123456789" });
    expect(result.enrichData).toBe(false);
  });

  // ---- Explicit boolean values ----

  it("accepts explicit true for both boolean fields", () => {
    const result = FeinLookupSchema.parse({
      fein: "123456789",
      validateExternal: true,
      enrichData: true,
    });
    expect(result.validateExternal).toBe(true);
    expect(result.enrichData).toBe(true);
  });
});
