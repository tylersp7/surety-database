/**
 * FEIN Lookup Tests
 *
 * Tests covering:
 * 1. Provider factory — env-driven provider selection and caching
 * 2. Cache layer — cache hits, misses, and expirations in validateFein()
 * 3. Lookup endpoint — POST /api/v1/fein/lookup integration tests
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest, NextResponse } from "next/server";

// ─── Top-level Mocks ────────────────────────────────────

vi.mock("@/lib/db", () => ({
  prisma: {
    organization: { findUnique: vi.fn() },
    principal: { findMany: vi.fn(), updateMany: vi.fn() },
    feinValidationCache: { findUnique: vi.fn(), upsert: vi.fn() },
    $queryRaw: vi.fn(),
  },
}));

vi.mock("@/lib/logger", () => ({
  createLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(),
}));

vi.mock("@/lib/rate-limit", () => ({
  checkRateLimit: vi
    .fn()
    .mockResolvedValue({ success: true, limit: 100, remaining: 99, reset: 0 }),
  rateLimitHeaders: vi.fn().mockReturnValue({}),
}));

vi.mock("@/lib/api", () => ({
  apiSuccess: vi.fn((data: unknown) => NextResponse.json({ data })),
  apiError: vi.fn((code: string, msg: string, status: number) =>
    NextResponse.json({ error: { code, message: msg } }, { status })
  ),
  withAuth: vi.fn((handler: Function) => handler),
  withVerifiedOrg: vi.fn((handler: Function) => handler),
  withActiveSubscription: vi.fn((handler: Function) => handler),
  parseBody: vi.fn(),
}));

// Top-level mock for fein-provider (used by endpoint tests).
// Factory/cache tests override this with vi.doUnmock per test.
vi.mock("@/lib/fein-provider", () => ({
  getFeinProvider: vi.fn(),
  validateFein: vi.fn(),
  _resetProvider: vi.fn(),
}));

import { prisma } from "@/lib/db";
import { parseBody } from "@/lib/api";
import { checkRateLimit } from "@/lib/rate-limit";

// ─── Helpers ────────────────────────────────────────────

const mockUser = {
  userId: "user-1",
  orgId: "org-1",
  orgVerified: true,
  role: "org_admin" as const,
};

function makeRequest(body: Record<string, unknown>): NextRequest {
  return new NextRequest("http://localhost/api/v1/fein/lookup", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

// Save original env values
const savedEnv: Record<string, string | undefined> = {};
function saveEnv(...keys: string[]) {
  for (const k of keys) savedEnv[k] = process.env[k];
}
function restoreEnv(...keys: string[]) {
  for (const k of keys) {
    if (savedEnv[k] !== undefined) process.env[k] = savedEnv[k];
    else delete process.env[k];
  }
}

const FEIN_ENV_KEYS = [
  "FEIN_PROVIDER",
  "EINSEARCH_API_KEY",
  "TAXIDPRO_API_KEY",
];

// ─── 1. Provider Factory Tests ──────────────────────────

describe("FEIN Provider Factory", () => {
  saveEnv(...FEIN_ENV_KEYS);

  beforeEach(() => {
    delete process.env.FEIN_PROVIDER;
    delete process.env.EINSEARCH_API_KEY;
    delete process.env.TAXIDPRO_API_KEY;
  });

  afterEach(() => {
    restoreEnv(...FEIN_ENV_KEYS);
  });

  async function loadRealModule() {
    vi.resetModules();
    vi.doUnmock("@/lib/fein-provider");
    const mod = await import("@/lib/fein-provider");
    mod._resetProvider();
    return mod;
  }

  it("returns null when FEIN_PROVIDER not set", async () => {
    const { getFeinProvider } = await loadRealModule();
    const provider = getFeinProvider();
    expect(provider).toBeNull();
  });

  it("returns EINSearchProvider when FEIN_PROVIDER=einsearch and API key set", async () => {
    process.env.FEIN_PROVIDER = "einsearch";
    process.env.EINSEARCH_API_KEY = "test-key-123";

    const { getFeinProvider } = await loadRealModule();
    const provider = getFeinProvider();
    expect(provider).not.toBeNull();
    expect(provider!.name).toBe("einsearch");
  });

  it("returns TaxIdProProvider when FEIN_PROVIDER=taxidpro and API key set", async () => {
    process.env.FEIN_PROVIDER = "taxidpro";
    process.env.TAXIDPRO_API_KEY = "test-key-456";

    const { getFeinProvider } = await loadRealModule();
    const provider = getFeinProvider();
    expect(provider).not.toBeNull();
    expect(provider!.name).toBe("taxidpro");
  });

  it("returns null when FEIN_PROVIDER=einsearch but no API key", async () => {
    process.env.FEIN_PROVIDER = "einsearch";
    delete process.env.EINSEARCH_API_KEY;

    const { getFeinProvider } = await loadRealModule();
    const provider = getFeinProvider();
    expect(provider).toBeNull();
  });

  it("returns null for unknown FEIN_PROVIDER value", async () => {
    process.env.FEIN_PROVIDER = "unknown-provider";

    const { getFeinProvider } = await loadRealModule();
    const provider = getFeinProvider();
    expect(provider).toBeNull();
  });
});

// ─── 2. Cache Logic Tests ───────────────────────────────

describe("validateFein Cache Logic", () => {
  saveEnv(...FEIN_ENV_KEYS);

  beforeEach(() => {
    process.env.FEIN_PROVIDER = "einsearch";
    process.env.EINSEARCH_API_KEY = "test-key-cache";
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    restoreEnv(...FEIN_ENV_KEYS);
    vi.unstubAllGlobals();
  });

  async function loadRealModule() {
    vi.resetModules();
    vi.doUnmock("@/lib/fein-provider");
    const mod = await import("@/lib/fein-provider");
    mod._resetProvider();
    // Re-import prisma mock (resetModules clears cached imports)
    const dbMod = await import("@/lib/db");
    // Clear mock call history from prior tests
    vi.mocked(dbMod.prisma.feinValidationCache.findUnique).mockReset();
    vi.mocked(dbMod.prisma.feinValidationCache.upsert).mockReset();
    return { ...mod, prisma: dbMod.prisma };
  }

  it("returns cached result on cache hit (not expired)", async () => {
    const { validateFein, prisma: p } = await loadRealModule();

    const futureDate = new Date();
    futureDate.setDate(futureDate.getDate() + 30);

    vi.mocked(p.feinValidationCache.findUnique).mockResolvedValue({
      fein: "123456789",
      isValid: true,
      provider: "einsearch",
      businessName: "Acme Corp",
      address: {
        street: "123 Main St",
        city: "Denver",
        state: "CO",
        zip: "80202",
      },
      officers: [{ name: "John Doe", title: "CEO" }],
      expiresAt: futureDate,
      validatedAt: new Date(),
    } as any);

    const result = await validateFein("12-3456789");

    expect(result).not.toBeNull();
    expect(result!.isValid).toBe(true);
    expect(result!.provider).toBe("einsearch");
    expect(result!.businessName).toBe("Acme Corp");
    expect(result!.address).toEqual({
      street: "123 Main St",
      city: "Denver",
      state: "CO",
      zip: "80202",
    });
    expect(result!.officers).toEqual([{ name: "John Doe", title: "CEO" }]);

    // Provider (fetch) should NOT have been called
    expect(fetch).not.toHaveBeenCalled();
    // Upsert should NOT have been called
    expect(p.feinValidationCache.upsert).not.toHaveBeenCalled();
  });

  it("calls provider on cache miss and upserts result", async () => {
    const { validateFein, prisma: p } = await loadRealModule();

    // No cache entry
    vi.mocked(p.feinValidationCache.findUnique).mockResolvedValue(null);

    // Mock fetch for provider API
    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        business_name: "New Company LLC",
        address: {
          street: "456 Oak Ave",
          city: "Austin",
          state: "TX",
          zip: "78701",
        },
        officers: [{ name: "Jane Smith", title: "President" }],
      }),
    } as Response);

    const result = await validateFein("987654321");

    expect(result).not.toBeNull();
    expect(result!.isValid).toBe(true);
    expect(result!.provider).toBe("einsearch");
    expect(result!.businessName).toBe("New Company LLC");

    // fetch should have been called
    expect(fetch).toHaveBeenCalledOnce();
    // Cache should have been upserted
    expect(p.feinValidationCache.upsert).toHaveBeenCalledOnce();
    const upsertCall = vi.mocked(p.feinValidationCache.upsert).mock
      .calls[0][0];
    expect(upsertCall.where).toEqual({ fein: "987654321" });
    expect(upsertCall.create.isValid).toBe(true);
    expect(upsertCall.create.provider).toBe("einsearch");
  });

  it("refreshes expired cache by calling provider", async () => {
    const { validateFein, prisma: p } = await loadRealModule();

    const pastDate = new Date();
    pastDate.setDate(pastDate.getDate() - 10);

    // Expired cache entry
    vi.mocked(p.feinValidationCache.findUnique).mockResolvedValue({
      fein: "111222333",
      isValid: true,
      provider: "einsearch",
      businessName: "Old Data",
      address: null,
      officers: null,
      expiresAt: pastDate,
      validatedAt: new Date(pastDate.getTime() - 90 * 24 * 60 * 60 * 1000),
    } as any);

    // Mock fetch for refresh call
    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        business_name: "Updated Data Inc",
        address: null,
        officers: null,
      }),
    } as Response);

    const result = await validateFein("11-1222333");

    expect(result).not.toBeNull();
    expect(result!.businessName).toBe("Updated Data Inc");

    // Provider should have been called (cache expired)
    expect(fetch).toHaveBeenCalledOnce();
    // Cache should have been upserted
    expect(p.feinValidationCache.upsert).toHaveBeenCalledOnce();
  });
});

// ─── 3. Lookup Endpoint Tests ───────────────────────────
//
// Each test re-imports the route after resetting modules and re-mocking
// fein-provider, so the route always gets the mocked version.

describe("POST /api/v1/fein/lookup", () => {
  beforeEach(() => {
    vi.resetAllMocks();

    // Re-establish default mock implementations after resetAllMocks
    vi.mocked(prisma.organization.findUnique).mockResolvedValue({
      id: "org-1",
      subscriptionPlan: "professional",
    } as any);

    vi.mocked(checkRateLimit).mockResolvedValue({
      success: true,
      limit: 100,
      remaining: 99,
      reset: 0,
    });
  });

  async function loadRoute() {
    // Re-mock fein-provider (may have been doUnmocked by cache tests)
    vi.doMock("@/lib/fein-provider", () => ({
      getFeinProvider: vi.fn(),
      validateFein: vi.fn(),
      _resetProvider: vi.fn(),
    }));
    vi.resetModules();
    const route = await import("@/app/api/v1/fein/lookup/route");
    // Also re-import the mocked fein-provider to get the fresh mock fns
    const feinMod = await import("@/lib/fein-provider");
    // Re-import the mocked api and rate-limit modules for the fresh references
    const apiMod = await import("@/lib/api");
    const rlMod = await import("@/lib/rate-limit");
    const dbMod = await import("@/lib/db");
    return {
      POST: route.POST,
      getFeinProvider: feinMod.getFeinProvider,
      validateFein: feinMod.validateFein,
      parseBody: apiMod.parseBody,
      checkRateLimit: rlMod.checkRateLimit,
      prisma: dbMod.prisma,
    };
  }

  it("returns matching principals with report summaries", async () => {
    const { POST, getFeinProvider, parseBody: pb, prisma: p } =
      await loadRoute();
    const req = makeRequest({ fein: "12-3456789" });

    vi.mocked(p.organization.findUnique).mockResolvedValue({
      id: "org-1",
      subscriptionPlan: "professional",
    } as any);

    vi.mocked(pb).mockResolvedValue({
      fein: "12-3456789",
      validateExternal: false,
      enrichData: false,
    });

    vi.mocked(p.principal.findMany).mockResolvedValue([
      {
        id: "p-1",
        canonicalName: "ACME CORP",
        state: "CO",
        feinValidatedAt: new Date("2025-01-15"),
        feinIsValid: true,
        feinValidProvider: "einsearch",
      },
      {
        id: "p-2",
        canonicalName: "ACME CORP DBA ACME BUILDERS",
        state: "CO",
        feinValidatedAt: null,
        feinIsValid: null,
        feinValidProvider: null,
      },
    ] as any);

    vi.mocked(p.$queryRaw).mockResolvedValue([
      {
        principal_id: "p-1",
        event_type: "paid_claim",
        count: 2,
        max_date: new Date("2024-06-15"),
      },
      {
        principal_id: "p-1",
        event_type: "formal_default_takeover",
        count: 1,
        max_date: new Date("2024-03-10"),
      },
    ] as any);

    vi.mocked(getFeinProvider).mockReturnValue(null);

    const res = await POST(req, {
      user: mockUser,
      params: Promise.resolve({}),
    } as any);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.data.fein).toBe("123456789");
    expect(json.data.principals).toHaveLength(2);

    const p1 = json.data.principals[0];
    expect(p1.canonicalName).toBe("ACME CORP");
    expect(p1.reportSummary.totalReports).toBe(3);
    expect(p1.reportSummary.paidClaimCount).toBe(2);
    expect(p1.reportSummary.defaultCount).toBe(1);
    expect(p1.reportSummary.mostRecentEventDate).toBe("2024-06-15");
    expect(p1.feinValidation).not.toBeNull();
    expect(p1.feinValidation.isValid).toBe(true);

    const p2 = json.data.principals[1];
    expect(p2.reportSummary.totalReports).toBe(0);
    expect(p2.feinValidation).toBeNull();
  });

  it("returns validation: null when no provider configured", async () => {
    const { POST, getFeinProvider, parseBody: pb, prisma: p } =
      await loadRoute();
    const req = makeRequest({ fein: "12-3456789", validateExternal: true });

    vi.mocked(p.organization.findUnique).mockResolvedValue({
      id: "org-1",
      subscriptionPlan: "professional",
    } as any);

    vi.mocked(pb).mockResolvedValue({
      fein: "12-3456789",
      validateExternal: true,
      enrichData: false,
    });
    vi.mocked(p.principal.findMany).mockResolvedValue([]);
    vi.mocked(getFeinProvider).mockReturnValue(null);

    const res = await POST(req, {
      user: mockUser,
      params: Promise.resolve({}),
    } as any);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.data.validation).toBeNull();
    expect(json.data.enrichment).toBeNull();
  });

  it("returns 429 when rate limited", async () => {
    const { POST, checkRateLimit: rl, prisma: p } = await loadRoute();
    const req = makeRequest({ fein: "12-3456789" });

    vi.mocked(p.organization.findUnique).mockResolvedValue({
      id: "org-1",
      subscriptionPlan: "professional",
    } as any);

    vi.mocked(rl).mockResolvedValue({
      success: false,
      limit: 100,
      remaining: 0,
      reset: Date.now() + 60000,
    });

    const res = await POST(req, {
      user: mockUser,
      params: Promise.resolve({}),
    } as any);
    const json = await res.json();

    expect(res.status).toBe(429);
    expect(json.error.code).toBe("RATE_LIMITED");
  });

  it("returns validation data when validateExternal=true and provider configured", async () => {
    const {
      POST,
      getFeinProvider,
      validateFein,
      parseBody: pb,
      prisma: p,
    } = await loadRoute();
    const req = makeRequest({ fein: "98-7654321", validateExternal: true });

    vi.mocked(p.organization.findUnique).mockResolvedValue({
      id: "org-1",
      subscriptionPlan: "professional",
    } as any);

    vi.mocked(pb).mockResolvedValue({
      fein: "98-7654321",
      validateExternal: true,
      enrichData: false,
    });

    vi.mocked(p.principal.findMany).mockResolvedValue([
      {
        id: "p-10",
        canonicalName: "VALIDATED CO",
        state: "TX",
        feinValidatedAt: null,
        feinIsValid: null,
        feinValidProvider: null,
      },
    ] as any);
    vi.mocked(p.$queryRaw).mockResolvedValue([] as any);
    vi.mocked(p.principal.updateMany).mockResolvedValue({ count: 1 } as any);

    vi.mocked(getFeinProvider).mockReturnValue({
      name: "einsearch",
      validate: vi.fn(),
    });
    vi.mocked(validateFein).mockResolvedValue({
      isValid: true,
      provider: "einsearch",
      businessName: "Validated Co",
      address: {
        street: "789 Pine St",
        city: "Houston",
        state: "TX",
        zip: "77001",
      },
      officers: [{ name: "Bob Builder", title: "Owner" }],
    });

    const res = await POST(req, {
      user: mockUser,
      params: Promise.resolve({}),
    } as any);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.data.validation).not.toBeNull();
    expect(json.data.validation.isValid).toBe(true);
    expect(json.data.validation.provider).toBe("einsearch");
    expect(json.data.validation.validatedAt).toBeDefined();

    // Principal should have been updated
    expect(p.principal.updateMany).toHaveBeenCalledWith({
      where: { fein: "987654321" },
      data: expect.objectContaining({
        feinIsValid: true,
        feinValidProvider: "einsearch",
      }),
    });

    // enrichment should be null (enrichData=false)
    expect(json.data.enrichment).toBeNull();
  });

  it("returns enrichment data when enrichData=true", async () => {
    const {
      POST,
      getFeinProvider,
      validateFein,
      parseBody: pb,
      prisma: p,
    } = await loadRoute();
    const req = makeRequest({
      fein: "55-1234567",
      enrichData: true,
      validateExternal: true,
    });

    vi.mocked(p.organization.findUnique).mockResolvedValue({
      id: "org-1",
      subscriptionPlan: "professional",
    } as any);

    vi.mocked(pb).mockResolvedValue({
      fein: "55-1234567",
      validateExternal: true,
      enrichData: true,
    });

    vi.mocked(p.principal.findMany).mockResolvedValue([]);

    vi.mocked(getFeinProvider).mockReturnValue({
      name: "taxidpro",
      validate: vi.fn(),
    });
    vi.mocked(validateFein).mockResolvedValue({
      isValid: true,
      provider: "taxidpro",
      businessName: "Enriched LLC",
      address: {
        street: "100 Data Dr",
        city: "Seattle",
        state: "WA",
        zip: "98101",
      },
      officers: [
        { name: "Alice Wonderland", title: "CEO" },
        { name: "Bob Cat", title: "CFO" },
      ],
    });

    const res = await POST(req, {
      user: mockUser,
      params: Promise.resolve({}),
    } as any);
    const json = await res.json();

    expect(res.status).toBe(200);

    // Validation should be present
    expect(json.data.validation).not.toBeNull();
    expect(json.data.validation.isValid).toBe(true);

    // Enrichment should be present
    expect(json.data.enrichment).not.toBeNull();
    expect(json.data.enrichment.businessName).toBe("Enriched LLC");
    expect(json.data.enrichment.address).toEqual({
      street: "100 Data Dr",
      city: "Seattle",
      state: "WA",
      zip: "98101",
    });
    expect(json.data.enrichment.officers).toHaveLength(2);
    expect(json.data.enrichment.officers[0].name).toBe("Alice Wonderland");
  });
});
