/**
 * Search Multi-Signal Scoring Tests
 *
 * Tests the complex scoring logic in /api/v1/search/principals that combines:
 * - Tier 0: SSN last-four hash (deterministic, 1.00)
 * - Tier 1: License number (deterministic, 1.00)
 * - Tier 1b: FEIN (strong, 0.95)
 * - Tier 1c: Phone (strong, 0.92)
 * - Tier 2: Exact name (strong, 0.92)
 * - Tier 3: Fuzzy name/alias/spouse/associate matching
 * - Cross-signal boost: +0.05 per extra signal, capped at 0.99
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

// ─── Mocks ──────────────────────────────────────────────

vi.mock("@/lib/db", () => ({
  prisma: {
    organization: { findUnique: vi.fn() },
    principal: { findMany: vi.fn() },
    principalIdentifier: { findMany: vi.fn() },
    principalAssociate: { findMany: vi.fn() },
    $queryRaw: vi.fn(),
  },
}));

vi.mock("@/lib/auth", () => ({
  resolveUser: vi.fn(),
}));

vi.mock("@/lib/rate-limit", () => ({
  checkRateLimit: vi.fn(),
  rateLimitHeaders: vi.fn(),
}));

vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(),
}));

vi.mock("@/lib/search-cache", () => ({
  getCachedSearch: vi.fn(),
  setCachedSearch: vi.fn(),
}));

vi.mock("@/lib/ssn", () => ({
  hashSsnLastFour: vi.fn(),
  isSsnEnabled: vi.fn(),
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = (await importOriginal()) as any;
  return {
    ...actual,
    withAuth: vi.fn((handler) => handler),
    withVerifiedOrg: vi.fn((handler) => handler),
  };
});

import { POST } from "@/app/api/v1/search/principals/route";
import { resolveUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { checkRateLimit, rateLimitHeaders } from "@/lib/rate-limit";
import { getCachedSearch, setCachedSearch } from "@/lib/search-cache";
import { hashSsnLastFour, isSsnEnabled } from "@/lib/ssn";

// ─── Helpers ────────────────────────────────────────────

function fakeSearchRequest(body: Record<string, unknown>): NextRequest {
  return new NextRequest(new URL("http://localhost/api/v1/search/principals"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

const fakeUser = {
  userId: "user-1",
  orgId: "org-1",
  orgVerified: true,
  role: "reporter" as const,
};

const fakeCtx = {
  params: Promise.resolve({}),
  user: fakeUser,
};

function setupDefaultMocks() {
  vi.mocked(resolveUser).mockResolvedValue(fakeUser);
  vi.mocked(prisma.organization.findUnique).mockResolvedValue({ subscriptionPlan: "professional" } as any);
  vi.mocked(checkRateLimit).mockResolvedValue({ success: true, remaining: 99, limit: 100, reset: Date.now() + 60000 });
  vi.mocked(rateLimitHeaders).mockReturnValue({});
  vi.mocked(getCachedSearch).mockResolvedValue(null);
  vi.mocked(isSsnEnabled).mockReturnValue(true);
  vi.mocked(hashSsnLastFour).mockReturnValue("hashed_ssn");
  vi.mocked(prisma.principal.findMany).mockResolvedValue([]);
  vi.mocked(prisma.principalAssociate.findMany).mockResolvedValue([]);
  vi.mocked(prisma.principalIdentifier.findMany).mockResolvedValue([]);
  vi.mocked(prisma.$queryRaw).mockResolvedValue([]);
}

// ─── Tests ──────────────────────────────────────────────

describe("Search Multi-Signal Scoring", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    setupDefaultMocks();
  });

  afterEach(() => {
    vi.resetAllMocks();
  });

  describe("Deterministic signals (tier 0-1, score 1.00)", () => {
    it("SSN match returns score 1.00, tier deterministic", async () => {
      vi.mocked(prisma.principal.findMany)
        .mockResolvedValueOnce([{ id: "p1", canonicalName: "John Doe", state: "CA" }] as any);

      const req = fakeSearchRequest({ query: "John Doe", ssnLastFour: "1234" });
      const res = await POST(req, fakeCtx);
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body.data.results[0].matchConfidence).toBe(1.0);
      expect(body.data.results[0].matchTier).toBe("deterministic");
      expect(body.data.results[0].matchSignals).toContain("ssn");
    });

    it("License match returns score 1.00, tier deterministic", async () => {
      vi.mocked(prisma.principalIdentifier.findMany).mockResolvedValueOnce([
        { principal: { id: "p2", canonicalName: "Jane Smith", state: "TX" } },
      ] as any);

      const req = fakeSearchRequest({ query: "Jane Smith", licenseNumber: "ABC123" });
      const res = await POST(req, fakeCtx);
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body.data.results[0].matchConfidence).toBe(1.0);
      expect(body.data.results[0].matchTier).toBe("deterministic");
      expect(body.data.results[0].matchSignals).toContain("license");
    });
  });

  describe("Fuzzy matching (tier 3)", () => {
    it("Fuzzy name match returns appropriate score with tier fuzzy", async () => {
      vi.mocked(prisma.$queryRaw).mockResolvedValueOnce([
        { id: "p6", canonical_name: "Charlie Davis", state: "OR", sim: 0.75 },
      ]);

      const req = fakeSearchRequest({ query: "Charles Davis" });
      const res = await POST(req, fakeCtx);
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body.data.results[0].matchConfidence).toBe(0.75);
      expect(body.data.results[0].matchTier).toBe("fuzzy");
      expect(body.data.results[0].matchSignals).toContain("name_fuzzy");
    });

    it("Fuzzy match below minimum threshold (0.3) is excluded", async () => {
      vi.mocked(prisma.$queryRaw).mockResolvedValueOnce([
        { id: "p99", canonical_name: "Totally Different", state: "CA", sim: 0.2 },
      ]);

      const req = fakeSearchRequest({ query: "Search Query" });
      const res = await POST(req, fakeCtx);
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body.data.results).toHaveLength(0);
    });
  });

  describe("Cross-signal boosting", () => {
    it("Same principal found via multiple signals gets union + boost", async () => {
      // License match
      vi.mocked(prisma.principalIdentifier.findMany).mockResolvedValueOnce([
        { principal: { id: "p10", canonicalName: "Multi Match", state: "FL" } },
      ] as any);

      // Fuzzy name also matches
      vi.mocked(prisma.$queryRaw).mockResolvedValueOnce([
        { id: "p10", canonical_name: "Multi Match", state: "FL", sim: 0.88 },
      ]);

      const req = fakeSearchRequest({ query: "Multi Match", licenseNumber: "LIC123" });
      const res = await POST(req, fakeCtx);
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body.data.results).toHaveLength(1);
      expect(body.data.results[0].principalId).toBe("p10");
      // Should have both signals
      expect(body.data.results[0].matchSignals).toContain("license");
      expect(body.data.results[0].matchSignals).toContain("name_fuzzy");
      // Score should be boosted and capped at 0.99
      expect(body.data.results[0].matchConfidence).toBeLessThanOrEqual(0.99);
      expect(body.data.results[0].matchConfidence).toBeGreaterThan(0.95);
    });

    it("Boost is capped at 0.99 regardless of signal count", async () => {
      // SSN match
      vi.mocked(prisma.principal.findMany)
        .mockResolvedValueOnce([{ id: "p9", canonicalName: "Multi", state: "TX" }] as any);

      // License match
      vi.mocked(prisma.principalIdentifier.findMany).mockResolvedValueOnce([
        { principal: { id: "p9", canonicalName: "Multi", state: "TX" } },
      ] as any);

      // Fuzzy match
      vi.mocked(prisma.$queryRaw).mockResolvedValueOnce([
        { id: "p9", canonical_name: "Multi", state: "TX", sim: 0.85 },
      ]);

      const req = fakeSearchRequest({
        query: "Multi",
        ssnLastFour: "9999",
        licenseNumber: "LIC999",
      });
      const res = await POST(req, fakeCtx);
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body.data.results[0].matchConfidence).toBe(0.99);
      expect(body.data.results[0].matchSignals.length).toBeGreaterThanOrEqual(3);
    });
  });

  describe("Result ordering", () => {
    it("Results sorted by confidence descending", async () => {
      vi.mocked(prisma.$queryRaw).mockResolvedValueOnce([
        { id: "p12", canonical_name: "Close Match", state: "CA", sim: 0.8 },
        { id: "p13", canonical_name: "Medium Match", state: "CA", sim: 0.6 },
      ]);

      const req = fakeSearchRequest({ query: "Fuzzy Query" });
      const res = await POST(req, fakeCtx);
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body.data.results.length).toBeGreaterThanOrEqual(2);
      // Should be sorted descending
      expect(body.data.results[0].matchConfidence).toBeGreaterThan(body.data.results[1].matchConfidence);
    });

    it("Deterministic matches appear before fuzzy matches", async () => {
      vi.mocked(prisma.principalIdentifier.findMany).mockResolvedValueOnce([
        { principal: { id: "p14", canonicalName: "Licensed Pro", state: "TX" } },
      ] as any);

      vi.mocked(prisma.$queryRaw).mockResolvedValueOnce([
        { id: "p15", canonical_name: "Similar Pro", state: "TX", sim: 0.95 },
      ]);

      const req = fakeSearchRequest({ query: "Licensed Pro", licenseNumber: "TX123" });
      const res = await POST(req, fakeCtx);
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body.data.results[0].matchTier).toBe("deterministic");
      expect(body.data.results[0].matchConfidence).toBeGreaterThanOrEqual(0.95);
      expect(body.data.results[1].matchTier).toBe("fuzzy");
    });
  });

  describe("Cache behavior", () => {
    it("Returns cached results when available", async () => {
      const cachedResponse = {
        results: [
          {
            principalId: "cached-1",
            canonicalName: "Cached Result",
            state: "CA",
            matchConfidence: 0.92,
            matchTier: "strong" as const,
            matchSignals: ["name_exact"],
            summary: { totalReports: 5, paidClaimCount: 2, defaultCount: 1, mostRecentEventDate: "2025-01-15" },
          },
        ],
        total: 1,
        warnings: [],
      };

      vi.mocked(getCachedSearch).mockResolvedValueOnce(cachedResponse);

      const req = fakeSearchRequest({ query: "Cached Result" });
      const res = await POST(req, fakeCtx);
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body.data).toEqual(cachedResponse);
      expect(prisma.principal.findMany).not.toHaveBeenCalled();
    });

    it("Sets cache after fresh search", async () => {
      vi.mocked(prisma.$queryRaw).mockResolvedValueOnce([
        { id: "p16", canonical_name: "Fresh", state: "NY", sim: 0.75 },
      ]);

      const req = fakeSearchRequest({ query: "Fresh Search" });
      await POST(req, fakeCtx);

      expect(setCachedSearch).toHaveBeenCalledWith(
        "org-1",
        expect.objectContaining({ query: "Fresh Search" }),
        expect.objectContaining({ results: expect.any(Array), total: expect.any(Number) })
      );
    });
  });

  describe("Rate limiting", () => {
    it("Returns 429 when rate limit exceeded", async () => {
      vi.mocked(checkRateLimit).mockResolvedValueOnce({ success: false, remaining: 0, limit: 100, reset: Date.now() + 60000 });
      vi.mocked(rateLimitHeaders).mockReturnValueOnce({ "X-RateLimit-Remaining": "0" });

      const req = fakeSearchRequest({ query: "Rate Limited" });
      const res = await POST(req, fakeCtx);
      const body = await res.json();

      expect(res.status).toBe(429);
      expect(body.error.code).toBe("RATE_LIMITED");
    });
  });

  describe("SSN disabled fallback", () => {
    it("Returns warning when SSN search is disabled", async () => {
      vi.mocked(isSsnEnabled).mockReturnValue(false);
      vi.mocked(prisma.$queryRaw).mockResolvedValueOnce([
        { id: "p18", canonical_name: "No SSN", state: "AZ", sim: 0.75 },
      ]);

      const req = fakeSearchRequest({ query: "No SSN", ssnLastFour: "1234" });
      const res = await POST(req, fakeCtx);
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body.data.warnings).toContainEqual(expect.stringContaining("SSN search is not available"));
    });
  });

  describe("State boost", () => {
    it("Fuzzy match with matching state gets state boost", async () => {
      const baseSim = 0.7;
      vi.mocked(prisma.$queryRaw).mockResolvedValueOnce([
        { id: "p19", canonical_name: "State Match", state: "CA", sim: baseSim },
      ]);

      const req = fakeSearchRequest({ query: "State Match", state: "CA" });
      const res = await POST(req, fakeCtx);
      const body = await res.json();

      expect(res.status).toBe(200);
      // Should be boosted above base score
      expect(body.data.results[0].matchConfidence).toBeGreaterThan(baseSim);
      expect(body.data.results[0].matchConfidence).toBeLessThanOrEqual(0.99);
    });

    it("No boost when states don't match", async () => {
      vi.mocked(prisma.$queryRaw).mockResolvedValueOnce([
        { id: "p20", canonical_name: "Different State", state: "NY", sim: 0.7 },
      ]);

      const req = fakeSearchRequest({ query: "Different State", state: "CA" });
      const res = await POST(req, fakeCtx);
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body.data.results[0].matchConfidence).toBe(0.7);
    });
  });

  describe("Pagination and result count", () => {
    it("Pagination limits returned results but reports total", async () => {
      vi.mocked(prisma.$queryRaw).mockResolvedValueOnce([
        { id: "p24", canonical_name: "Result 1", state: "CA", sim: 0.9 },
        { id: "p25", canonical_name: "Result 2", state: "CA", sim: 0.8 },
        { id: "p26", canonical_name: "Result 3", state: "CA", sim: 0.7 },
        { id: "p27", canonical_name: "Result 4", state: "CA", sim: 0.6 },
        { id: "p28", canonical_name: "Result 5", state: "CA", sim: 0.5 },
      ]);

      const req = fakeSearchRequest({ query: "Many Results", pageSize: 3 });
      const res = await POST(req, fakeCtx);
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body.data.results).toHaveLength(3);
      expect(body.data.total).toBeGreaterThanOrEqual(3);
    });

    it("Results include disambiguation warning when matches found", async () => {
      vi.mocked(prisma.$queryRaw).mockResolvedValueOnce([
        { id: "p29", canonical_name: "Warning Test", state: "WA", sim: 0.75 },
      ]);

      const req = fakeSearchRequest({ query: "Warning Test" });
      const res = await POST(req, fakeCtx);
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body.data.results.length).toBeGreaterThan(0);
      expect(body.data.warnings).toContainEqual(expect.stringContaining("Results may include similar names"));
    });

    it("Match confidence is rounded to 2 decimal places", async () => {
      vi.mocked(prisma.$queryRaw).mockResolvedValueOnce([
        { id: "p31", canonical_name: "Precision Test", state: "CA", sim: 0.876543 },
      ]);

      const req = fakeSearchRequest({ query: "Precision Test" });
      const res = await POST(req, fakeCtx);
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body.data.results[0].matchConfidence).toBe(0.88);
    });
  });
});
