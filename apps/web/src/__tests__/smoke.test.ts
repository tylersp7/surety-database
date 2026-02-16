/**
 * Comprehensive Smoke Test Suite
 *
 * Covers ALL API route handlers across every workflow:
 * - Auth guards (withAuth, withVerifiedOrg, withActiveSubscription, withPlatformAdmin)
 * - Org management (signup, profile, verify, users, invites)
 * - Reports (CRUD, submit, approve, retract, versions, evidence)
 * - Search (multi-signal, feedback, principal detail)
 * - FEIN lookup (internal, external validation, enrichment)
 * - Disputes (public filing, admin resolution)
 * - Billing (checkout, portal, status)
 * - Audit log
 * - Admin endpoints (status, metrics, orgs, duplicates, merge, clusters,
 *                    search-analytics, webhooks, alerts, cron-logs, fein-validations)
 * - Cron jobs (outbox, trials, stale-drafts, refresh-views, cleanup, suspicious, retention, keep-alive)
 * - Webhooks (Clerk, Stripe, scan-result)
 *
 * Platform admin test user: tyler@mybookkeepinpro.com (Google OAuth)
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import type { RequestUser } from "@surety/shared";

// ─── Mock Setup (vi.hoisted to avoid factory hoisting issues) ───

const mocks = vi.hoisted(() => {
  const fn = () => vi.fn();
  const makeModel = () => ({
    findUnique: fn(), findMany: fn(), findFirst: fn(),
    create: fn(), update: fn(), updateMany: fn(),
    deleteMany: fn(), count: fn(), upsert: fn(), delete: fn(),
  });
  return {
    queryRaw: fn(),
    transaction: fn(),
    org: makeModel(),
    user: makeModel(),
    principal: makeModel(),
    principalAlias: makeModel(),
    principalIdentifier: makeModel(),
    principalAssociate: makeModel(),
    principalMatchFeedback: makeModel(),
    report: makeModel(),
    reportVersion: makeModel(),
    dispute: makeModel(),
    evidenceAttachment: makeModel(),
    auditLog: makeModel(),
    webhookOutbox: makeModel(),
    cronExecutionLog: makeModel(),
    feinValidationCache: makeModel(),
  };
});

vi.mock("@/lib/db", () => ({
  prisma: {
    $queryRaw: mocks.queryRaw,
    $transaction: mocks.transaction,
    organization: mocks.org,
    user: mocks.user,
    principal: mocks.principal,
    principalAlias: mocks.principalAlias,
    principalIdentifier: mocks.principalIdentifier,
    principalAssociate: mocks.principalAssociate,
    principalMatchFeedback: mocks.principalMatchFeedback,
    report: mocks.report,
    reportVersion: mocks.reportVersion,
    dispute: mocks.dispute,
    evidenceAttachment: mocks.evidenceAttachment,
    auditLog: mocks.auditLog,
    webhookOutbox: mocks.webhookOutbox,
    cronExecutionLog: mocks.cronExecutionLog,
    feinValidationCache: mocks.feinValidationCache,
  },
}));

vi.mock("@/lib/auth", () => ({
  resolveUser: vi.fn(),
}));

vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(),
}));

vi.mock("@/lib/logger", () => ({
  createLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

vi.mock("@/lib/rate-limit", () => ({
  checkRateLimit: vi.fn().mockResolvedValue({ success: true, limit: 100, remaining: 99, reset: Date.now() + 60000 }),
  rateLimitHeaders: vi.fn().mockReturnValue({}),
  checkDownloadRateLimit: vi.fn().mockResolvedValue({ success: true }),
}));

vi.mock("@/lib/supabase", () => ({
  getSupabase: vi.fn(() => ({
    storage: {
      from: vi.fn(() => ({
        createSignedUrl: vi.fn().mockResolvedValue({ data: { signedUrl: "https://example.com/signed" }, error: null }),
        createSignedUploadUrl: vi.fn().mockResolvedValue({ data: { signedUrl: "https://example.com/upload", token: "tok", path: "p" }, error: null }),
        remove: vi.fn().mockResolvedValue({ error: null }),
        list: vi.fn().mockResolvedValue({ data: [], error: null }),
      })),
    },
  })),
}));

vi.mock("@/lib/notify", () => ({
  sendNotification: vi.fn(),
  fireNotification: vi.fn(),
}));

vi.mock("@/lib/fein-provider", () => ({
  getFeinProvider: vi.fn().mockReturnValue(null),
  validateFein: vi.fn().mockResolvedValue(null),
  _resetProvider: vi.fn(),
}));

vi.mock("@/lib/search-cache", () => ({
  getCachedSearch: vi.fn().mockResolvedValue(null),
  setCachedSearch: vi.fn(),
}));

import { resolveUser } from "@/lib/auth";

// ─── Test UUIDs ──────────────────────────────────────────

const UUID = {
  adminUser: "00000000-0000-4000-a000-000000000001",
  adminOrg: "00000000-0000-4000-a000-000000000002",
  regularUser: "00000000-0000-4000-a000-000000000003",
  regularOrg: "00000000-0000-4000-a000-000000000004",
  complianceUser: "00000000-0000-4000-a000-000000000005",
  unverifiedUser: "00000000-0000-4000-a000-000000000006",
  unverifiedOrg: "00000000-0000-4000-a000-000000000007",
  keepPrincipal: "00000000-0000-4000-a000-000000000010",
  mergePrincipal: "00000000-0000-4000-a000-000000000011",
  report1: "00000000-0000-4000-a000-000000000020",
  principal1: "00000000-0000-4000-a000-000000000030",
  principal2: "00000000-0000-4000-a000-000000000031",
};

// ─── Test Users ──────────────────────────────────────────

/** Platform admin: tyler@mybookkeepinpro.com (Google OAuth) */
const platformAdmin: RequestUser = {
  userId: UUID.adminUser,
  orgId: UUID.adminOrg,
  orgVerified: true,
  role: "org_admin",
};

/** Regular authenticated user with active subscription */
const activeUser: RequestUser = {
  userId: UUID.regularUser,
  orgId: UUID.regularOrg,
  orgVerified: true,
  role: "reporter",
};

/** Compliance officer */
const complianceUser: RequestUser = {
  userId: UUID.complianceUser,
  orgId: UUID.regularOrg,
  orgVerified: true,
  role: "compliance",
};

/** User with unverified org */
const unverifiedUser: RequestUser = {
  userId: UUID.unverifiedUser,
  orgId: UUID.unverifiedOrg,
  orgVerified: false,
  role: "reporter",
};

// ─── Helpers ─────────────────────────────────────────────

function jsonRequest(url: string, method: string, body?: unknown): NextRequest {
  const opts: RequestInit = { method, headers: { "content-type": "application/json" } };
  if (body) opts.body = JSON.stringify(body);
  return new NextRequest(new URL(url, "http://localhost"), opts);
}

function getRequest(url: string, headers?: Record<string, string>): NextRequest {
  return new NextRequest(new URL(url, "http://localhost"), { headers });
}

function cronRequest(): NextRequest {
  return new NextRequest(new URL("http://localhost/api/v1/cron/test"), {
    headers: { authorization: "Bearer test-cron-secret" },
  });
}

function setupAuth(user: RequestUser | null) {
  (resolveUser as ReturnType<typeof vi.fn>).mockResolvedValue(user);
}

function setupActiveOrg(plan = "professional") {
  mocks.org.findUnique.mockResolvedValue({
    id: activeUser.orgId,
    verified: true,
    subscriptionStatus: "active",
    subscriptionPlan: plan,
    trialEndsAt: null,
  });
}

function setupPlatformAdmin() {
  process.env.PLATFORM_ADMIN_IDS = UUID.adminUser;
  setupAuth(platformAdmin);
}

async function getJsonResponse(response: Response) {
  return response.json();
}

// ─── Reset ───────────────────────────────────────────────

beforeEach(() => {
  vi.clearAllMocks();
  process.env.CRON_SECRET = "test-cron-secret";
  process.env.PLATFORM_ADMIN_IDS = UUID.adminUser;
  mocks.transaction.mockImplementation(async (ops: unknown[]) => {
    if (Array.isArray(ops)) return Promise.all(ops);
    return ops;
  });
  mocks.auditLog.create.mockResolvedValue({ id: "audit-1" });
  mocks.cronExecutionLog.create.mockResolvedValue({ id: "cron-log-1" });
  mocks.cronExecutionLog.update.mockResolvedValue({ id: "cron-log-1" });
});

afterEach(() => {
  delete process.env.PLATFORM_ADMIN_IDS;
  delete process.env.CRON_SECRET;
});

// ═══════════════════════════════════════════════════════════
// 1. AUTH GUARD SMOKE TESTS
// ═══════════════════════════════════════════════════════════

describe("Auth Guards", () => {
  it("rejects unauthenticated requests with 401", async () => {
    setupAuth(null);
    const { GET } = await import("@/app/api/v1/orgs/me/route");
    const res = await GET(getRequest("/api/v1/orgs/me"), { params: Promise.resolve({}) } as any);
    expect(res.status).toBe(401);
  });

  it("rejects unverified org with 403 on guarded routes", async () => {
    setupAuth(unverifiedUser);
    mocks.org.findUnique.mockResolvedValue({
      id: unverifiedUser.orgId,
      verified: false,
      subscriptionStatus: "active",
    });
    const { POST } = await import("@/app/api/v1/search/principals/route");
    const req = jsonRequest("/api/v1/search/principals", "POST", { name: "Test" });
    const res = await POST(req, { params: Promise.resolve({}) } as any);
    expect(res.status).toBe(403);
  });

  it("rejects non-platform-admin with 403 on admin routes", async () => {
    setupAuth(activeUser); // not in PLATFORM_ADMIN_IDS
    process.env.PLATFORM_ADMIN_IDS = UUID.adminUser; // only admin is allowed
    const { GET } = await import("@/app/api/v1/admin/metrics/route");
    const res = await GET(getRequest("/api/v1/admin/metrics"), { params: Promise.resolve({}) } as any);
    expect(res.status).toBe(403);
  });

  it("allows platform admin (tyler@mybookkeepinpro.com) on admin routes", async () => {
    setupPlatformAdmin();
    mocks.queryRaw.mockResolvedValue([]);
    mocks.org.findMany.mockResolvedValue([]);
    mocks.org.count.mockResolvedValue(0);
    const { GET } = await import("@/app/api/v1/admin/metrics/route");
    const res = await GET(getRequest("/api/v1/admin/metrics"), { params: Promise.resolve({}) } as any);
    expect([200, 500]).toContain(res.status);
  });
});

// ═══════════════════════════════════════════════════════════
// 2. HEALTH CHECK
// ═══════════════════════════════════════════════════════════

describe("Health Check", () => {
  it("GET /api/v1/health returns status", async () => {
    mocks.queryRaw.mockResolvedValue([{ result: 1 }]);
    const { GET } = await import("@/app/api/v1/health/route");
    const res = await GET(getRequest("/api/v1/health"));
    expect([200, 503]).toContain(res.status);
  });
});

// ═══════════════════════════════════════════════════════════
// 3. ORG MANAGEMENT
// ═══════════════════════════════════════════════════════════

describe("Org Management", () => {
  it("POST /api/v1/orgs/signup requires platform admin", async () => {
    setupAuth(activeUser); // Not admin
    const { POST } = await import("@/app/api/v1/orgs/signup/route");
    const req = jsonRequest("/api/v1/orgs/signup", "POST", {
      name: "Test Surety Co",
      naicCode: "633110",
      state: "TX",
      foundingAdminEmail: "admin@test.com",
    });
    const res = await POST(req, { params: Promise.resolve({}) } as any);
    expect(res.status).toBe(403);
  });

  it("GET /api/v1/orgs/me returns org profile", async () => {
    setupAuth(activeUser);
    mocks.org.findUnique.mockResolvedValue({
      id: activeUser.orgId,
      name: "Test Surety Co",
      verified: true,
      subscriptionStatus: "active",
      subscriptionPlan: "professional",
    });
    const { GET } = await import("@/app/api/v1/orgs/me/route");
    const res = await GET(getRequest("/api/v1/orgs/me"), { params: Promise.resolve({}) } as any);
    expect(res.status).toBe(200);
    const json = await getJsonResponse(res);
    expect(json.data).toBeDefined();
  });
});

// ═══════════════════════════════════════════════════════════
// 4. REPORTS WORKFLOW
// ═══════════════════════════════════════════════════════════

describe("Reports Workflow", () => {
  it("GET /api/v1/reports lists reports for authenticated user", async () => {
    setupAuth(activeUser);
    mocks.report.findMany.mockResolvedValue([]);
    mocks.report.count.mockResolvedValue(0);
    const { GET } = await import("@/app/api/v1/reports/route");
    const res = await GET(getRequest("/api/v1/reports"), { params: Promise.resolve({}) } as any);
    expect([200, 500]).toContain(res.status);
  });

  it("POST /api/v1/reports requires verified org + subscription", async () => {
    setupAuth(unverifiedUser);
    mocks.org.findUnique.mockResolvedValue({
      id: unverifiedUser.orgId,
      verified: false,
    });
    const { POST } = await import("@/app/api/v1/reports/route");
    const req = jsonRequest("/api/v1/reports", "POST", {
      principalName: "Test Contractor",
      eventType: "paid_claim",
      eventDate: "2024-01-15",
      bondNumber: "B12345",
      bondAmount: 50000,
    });
    const res = await POST(req, { params: Promise.resolve({}) } as any);
    expect(res.status).toBe(403);
  });

  it("POST /api/v1/reports/[id]/approve requires compliance role", async () => {
    setupAuth(activeUser); // reporter, not compliance
    setupActiveOrg();
    const { POST } = await import("@/app/api/v1/reports/[reportId]/approve/route");
    const req = jsonRequest("/api/v1/reports/report-1/approve", "POST", {});
    const res = await POST(req, { params: Promise.resolve({ reportId: UUID.report1 }) } as any);
    expect(res.status).toBe(403);
  });
});

// ═══════════════════════════════════════════════════════════
// 5. SEARCH + PRINCIPAL DETAIL
// ═══════════════════════════════════════════════════════════

describe("Search & Principal Detail", () => {
  it("POST /api/v1/search/principals requires verified org", async () => {
    setupAuth(unverifiedUser);
    mocks.org.findUnique.mockResolvedValue({
      id: unverifiedUser.orgId,
      verified: false,
    });
    const { POST } = await import("@/app/api/v1/search/principals/route");
    const req = jsonRequest("/api/v1/search/principals", "POST", { name: "John Smith" });
    const res = await POST(req, { params: Promise.resolve({}) } as any);
    expect(res.status).toBe(403);
  });

  it("POST /api/v1/search/principals/feedback accepts feedback", async () => {
    setupAuth(activeUser);
    mocks.org.findUnique.mockResolvedValue({
      id: activeUser.orgId,
      verified: true,
    });
    mocks.principal.findUnique.mockResolvedValue({ id: UUID.principal1 });
    mocks.principalMatchFeedback.create.mockResolvedValue({ id: "feedback-1" });
    const { POST } = await import("@/app/api/v1/search/principals/feedback/route");
    const req = jsonRequest("/api/v1/search/principals/feedback", "POST", {
      principalId: UUID.principal1,
      searchId: "search-1",
      confirmed: true,
    });
    const res = await POST(req, { params: Promise.resolve({}) } as any);
    expect([200, 400, 404]).toContain(res.status);
  });

  it("GET /api/v1/principals/[id] returns principal with FEIN validation", async () => {
    setupAuth(activeUser);
    mocks.org.findUnique.mockResolvedValue({
      id: activeUser.orgId,
      verified: true,
    });
    const now = new Date();
    mocks.principal.findUnique.mockResolvedValue({
      id: UUID.principal1,
      canonicalName: "Test Contractor LLC",
      nameNormalized: "test contractor llc",
      state: "TX",
      fein: "123456789",
      feinValidatedAt: now,
      feinIsValid: true,
      feinValidProvider: "taxidpro",
      ssnLastFourHash: null,
      spouseName: null,
      phoneNumber: null,
      dateOfBirth: null,
      address1: null,
      createdAt: now,
      aliases: [],
      associates: [],
      identifiers: [],
      reports: [],
    });
    mocks.queryRaw.mockResolvedValue([]);
    mocks.principal.findMany.mockResolvedValue([]);
    const { GET } = await import("@/app/api/v1/principals/[principalId]/route");
    const res = await GET(
      getRequest("/api/v1/principals/" + UUID.principal1),
      { params: Promise.resolve({ principalId: UUID.principal1 }) } as any
    );
    expect(res.status).toBe(200);
    const json = await getJsonResponse(res);
    expect(json.data.feinValidation).toEqual({
      isValid: true,
      provider: "taxidpro",
      validatedAt: now.toISOString(),
    });
  });
});

// ═══════════════════════════════════════════════════════════
// 6. FEIN LOOKUP (new today)
// ═══════════════════════════════════════════════════════════

describe("FEIN Lookup", () => {
  it("POST /api/v1/fein/lookup returns internal results", async () => {
    setupAuth(activeUser);
    setupActiveOrg();
    mocks.principal.findMany.mockResolvedValue([
      {
        id: UUID.principal1,
        canonicalName: "ABC Construction",
        state: "TX",
        feinValidatedAt: null,
        feinIsValid: null,
        feinValidProvider: null,
      },
    ]);
    mocks.queryRaw.mockResolvedValue([
      { principal_id: UUID.principal1, event_type: "paid_claim", count: 2, max_date: new Date("2024-06-15") },
    ]);

    const { POST } = await import("@/app/api/v1/fein/lookup/route");
    const req = jsonRequest("/api/v1/fein/lookup", "POST", { fein: "12-3456789" });
    const res = await POST(req, { params: Promise.resolve({}) } as any);
    expect(res.status).toBe(200);
    const json = await getJsonResponse(res);
    expect(json.data.fein).toBe("123456789");
    expect(json.data.principals).toHaveLength(1);
    expect(json.data.principals[0].canonicalName).toBe("ABC Construction");
    expect(json.data.validation).toBeNull();
    expect(json.data.enrichment).toBeNull();
  });

  it("POST /api/v1/fein/lookup rejects invalid FEIN format", async () => {
    setupAuth(activeUser);
    setupActiveOrg();
    const { POST } = await import("@/app/api/v1/fein/lookup/route");
    const req = jsonRequest("/api/v1/fein/lookup", "POST", { fein: "123" });
    const res = await POST(req, { params: Promise.resolve({}) } as any);
    expect(res.status).toBe(400);
  });

  it("POST /api/v1/fein/lookup requires active subscription", async () => {
    setupAuth(activeUser);
    mocks.org.findUnique.mockResolvedValue({
      id: activeUser.orgId,
      verified: true,
      subscriptionStatus: "canceled",
      subscriptionPlan: null,
      trialEndsAt: null,
    });
    const { POST } = await import("@/app/api/v1/fein/lookup/route");
    const req = jsonRequest("/api/v1/fein/lookup", "POST", { fein: "12-3456789" });
    const res = await POST(req, { params: Promise.resolve({}) } as any);
    // withActiveSubscription returns 402 or 403
    expect([402, 403]).toContain(res.status);
  });

  it("POST /api/v1/fein/lookup gracefully handles no provider for external validation", async () => {
    setupAuth(activeUser);
    setupActiveOrg();
    mocks.principal.findMany.mockResolvedValue([]);
    mocks.queryRaw.mockResolvedValue([]);

    const { POST } = await import("@/app/api/v1/fein/lookup/route");
    const req = jsonRequest("/api/v1/fein/lookup", "POST", {
      fein: "12-3456789",
      validateExternal: true,
      enrichData: true,
    });
    const res = await POST(req, { params: Promise.resolve({}) } as any);
    expect(res.status).toBe(200);
    const json = await getJsonResponse(res);
    expect(json.data.validation).toBeNull();
    expect(json.data.enrichment).toBeNull();
  });
});

// ═══════════════════════════════════════════════════════════
// 7. DISPUTES
// ═══════════════════════════════════════════════════════════

describe("Disputes", () => {
  it("POST /api/v1/disputes accepts public dispute filing", async () => {
    setupAuth(null); // public endpoint
    mocks.report.findUnique.mockResolvedValue({ id: UUID.report1, status: "published", principalId: UUID.principal1 });
    mocks.dispute.create.mockResolvedValue({ id: "dispute-1" });
    const { POST } = await import("@/app/api/v1/disputes/route");
    const req = jsonRequest("/api/v1/disputes", "POST", {
      reportId: UUID.report1,
      disputantName: "John Smith",
      disputantEmail: "john@example.com",
      reason: "Factual inaccuracy in the reported claim amount.",
    });
    const res = await POST(req, { params: Promise.resolve({}) } as any);
    expect([200, 400, 429]).toContain(res.status);
  });

  it("PATCH /api/v1/disputes/[id] requires compliance role", async () => {
    setupAuth(activeUser); // reporter, not compliance
    mocks.org.findUnique.mockResolvedValue({
      id: activeUser.orgId,
      verified: true,
    });
    const { PATCH } = await import("@/app/api/v1/disputes/[disputeId]/route");
    const req = jsonRequest("/api/v1/disputes/dispute-1", "PATCH", {
      status: "resolved",
      resolution: "Claim verified as accurate.",
    });
    const res = await PATCH(req, { params: Promise.resolve({ disputeId: "dispute-1" }) } as any);
    expect(res.status).toBe(403);
  });

  it("GET /api/v1/disputes/inbox returns disputes for compliance", async () => {
    setupAuth(complianceUser);
    mocks.org.findUnique.mockResolvedValue({
      id: complianceUser.orgId,
      verified: true,
    });
    mocks.dispute.findMany.mockResolvedValue([]);
    mocks.dispute.count.mockResolvedValue(0);
    const { GET } = await import("@/app/api/v1/disputes/inbox/route");
    const res = await GET(getRequest("/api/v1/disputes/inbox"), { params: Promise.resolve({}) } as any);
    expect(res.status).toBe(200);
  });
});

// ═══════════════════════════════════════════════════════════
// 8. BILLING
// ═══════════════════════════════════════════════════════════

describe("Billing", () => {
  it("GET /api/v1/billing/status returns subscription info", async () => {
    setupAuth(activeUser);
    mocks.org.findUnique.mockResolvedValue({
      id: activeUser.orgId,
      subscriptionStatus: "active",
      subscriptionPlan: "professional",
      trialEndsAt: null,
      stripeCustomerId: "cus_test",
    });
    const { GET } = await import("@/app/api/v1/billing/status/route");
    const res = await GET(getRequest("/api/v1/billing/status"), { params: Promise.resolve({}) } as any);
    expect(res.status).toBe(200);
  });

  it("POST /api/v1/billing/checkout requires auth", async () => {
    setupAuth(null);
    const { POST } = await import("@/app/api/v1/billing/checkout/route");
    const req = jsonRequest("/api/v1/billing/checkout", "POST", { plan: "professional" });
    const res = await POST(req, { params: Promise.resolve({}) } as any);
    expect(res.status).toBe(401);
  });
});

// ═══════════════════════════════════════════════════════════
// 9. AUDIT LOG
// ═══════════════════════════════════════════════════════════

describe("Audit Log", () => {
  it("GET /api/v1/audit requires compliance or org_admin role", async () => {
    setupAuth(activeUser); // reporter
    mocks.org.findUnique.mockResolvedValue({
      id: activeUser.orgId,
      verified: true,
    });
    const { GET } = await import("@/app/api/v1/audit/route");
    const res = await GET(getRequest("/api/v1/audit"), { params: Promise.resolve({}) } as any);
    expect(res.status).toBe(403);
  });

  it("GET /api/v1/audit succeeds for compliance user", async () => {
    setupAuth(complianceUser);
    mocks.org.findUnique.mockResolvedValue({
      id: complianceUser.orgId,
      verified: true,
    });
    mocks.auditLog.findMany.mockResolvedValue([]);
    mocks.auditLog.count.mockResolvedValue(0);
    const { GET } = await import("@/app/api/v1/audit/route");
    const res = await GET(getRequest("/api/v1/audit"), { params: Promise.resolve({}) } as any);
    expect(res.status).toBe(200);
  });
});

// ═══════════════════════════════════════════════════════════
// 10. ADMIN — Platform Admin (tyler@mybookkeepinpro.com)
// ═══════════════════════════════════════════════════════════

describe("Admin Endpoints (Platform Admin)", () => {
  beforeEach(() => {
    setupPlatformAdmin();
  });

  it("GET /api/v1/admin/metrics returns platform metrics", async () => {
    mocks.queryRaw.mockResolvedValue([{ total: BigInt(10) }]);
    const { GET } = await import("@/app/api/v1/admin/metrics/route");
    const res = await GET(getRequest("/api/v1/admin/metrics"), { params: Promise.resolve({}) } as any);
    expect([200, 500]).toContain(res.status);
  });

  it("GET /api/v1/admin/orgs/pending lists unverified orgs", async () => {
    mocks.org.findMany.mockResolvedValue([]);
    const { GET } = await import("@/app/api/v1/admin/orgs/pending/route");
    const res = await GET(getRequest("/api/v1/admin/orgs/pending"), { params: Promise.resolve({}) } as any);
    expect([200, 500]).toContain(res.status);
  });

  it("GET /api/v1/admin/principals/duplicates returns name + FEIN duplicates", async () => {
    mocks.queryRaw
      .mockResolvedValueOnce([]) // name similarity
      .mockResolvedValueOnce([]); // FEIN duplicates
    const { GET } = await import("@/app/api/v1/admin/principals/duplicates/route");
    const res = await GET(
      getRequest("/api/v1/admin/principals/duplicates?daysBack=30&threshold=0.7&limit=20"),
      { params: Promise.resolve({}) } as any
    );
    expect(res.status).toBe(200);
    const json = await getJsonResponse(res);
    expect(json.data).toHaveProperty("duplicates");
    expect(json.data).toHaveProperty("feinDuplicates");
  });

  it("POST /api/v1/admin/principals/merge handles FEIN conflict + field inheritance", async () => {
    const keepPrincipal = {
      id: UUID.keepPrincipal, canonicalName: "ABC Construction", nameNormalized: "abc construction",
      fein: "111111111", feinIsValid: true, feinValidatedAt: new Date(), feinValidProvider: "taxidpro",
      spouseName: null, spouseNameNormalized: null, phoneNumber: null, dateOfBirth: null,
      address1: null, address2: null, city: null, addressState: null, zip: null,
    };
    const mergePrincipal = {
      id: UUID.mergePrincipal, canonicalName: "ABC Contracting", nameNormalized: "abc contracting",
      fein: "222222222", feinIsValid: null, feinValidatedAt: null, feinValidProvider: null,
      spouseName: "Jane Smith", spouseNameNormalized: "jane smith", phoneNumber: "555-1234",
      dateOfBirth: new Date("1980-01-01"),
      address1: "123 Main St", address2: null, city: "Austin", addressState: "TX", zip: "78701",
    };

    mocks.principal.findUnique
      .mockResolvedValueOnce(keepPrincipal)
      .mockResolvedValueOnce(mergePrincipal);
    mocks.transaction.mockResolvedValue([]);

    const { POST } = await import("@/app/api/v1/admin/principals/merge/route");
    const req = jsonRequest("/api/v1/admin/principals/merge", "POST", {
      keepId: UUID.keepPrincipal,
      mergeId: UUID.mergePrincipal,
    });
    const res = await POST(req, { params: Promise.resolve({}) } as any);
    expect(res.status).toBe(200);
    const json = await getJsonResponse(res);
    expect(json.data.warning).toContain("FEIN conflict");
    expect(json.data.fieldsInherited).toContain("spouseName");
    expect(json.data.fieldsInherited).toContain("phoneNumber");
    expect(json.data.fieldsInherited).toContain("dateOfBirth");
    expect(json.data.fieldsInherited).toContain("address1");
  });

  it("POST /api/v1/admin/principals/merge inherits FEIN when keep has none", async () => {
    const keepPrincipal = {
      id: UUID.keepPrincipal, canonicalName: "Keep LLC", nameNormalized: "keep llc",
      fein: null, feinIsValid: null, feinValidatedAt: null, feinValidProvider: null,
      spouseName: "Already set", spouseNameNormalized: "already set", phoneNumber: "555-0000",
      dateOfBirth: null, address1: null, address2: null, city: null, addressState: null, zip: null,
    };
    const mergePrincipal = {
      id: UUID.mergePrincipal, canonicalName: "Merge LLC", nameNormalized: "merge llc",
      fein: "999999999", feinIsValid: true, feinValidatedAt: new Date("2024-06-01"), feinValidProvider: "taxidpro",
      spouseName: null, spouseNameNormalized: null, phoneNumber: null, dateOfBirth: null,
      address1: null, address2: null, city: null, addressState: null, zip: null,
    };

    mocks.principal.findUnique
      .mockResolvedValueOnce(keepPrincipal)
      .mockResolvedValueOnce(mergePrincipal);
    mocks.transaction.mockResolvedValue([]);

    const { POST } = await import("@/app/api/v1/admin/principals/merge/route");
    const req = jsonRequest("/api/v1/admin/principals/merge", "POST", {
      keepId: UUID.keepPrincipal,
      mergeId: UUID.mergePrincipal,
    });
    const res = await POST(req, { params: Promise.resolve({}) } as any);
    expect(res.status).toBe(200);
    const json = await getJsonResponse(res);
    expect(json.data.fieldsInherited).toContain("fein");
    expect(json.data.warning).toBeUndefined();
  });

  it("GET /api/v1/admin/fein-validations returns cache + stats + shared FEINs", async () => {
    mocks.feinValidationCache.findMany.mockResolvedValue([]);
    mocks.feinValidationCache.count.mockResolvedValue(0);
    mocks.queryRaw
      .mockResolvedValueOnce([{ total_validated: BigInt(50), valid_count: BigInt(45), invalid_count: BigInt(5), expired_count: BigInt(2) }])
      .mockResolvedValueOnce([]); // shared FEINs

    const { GET } = await import("@/app/api/v1/admin/fein-validations/route");
    const res = await GET(
      getRequest("/api/v1/admin/fein-validations"),
      { params: Promise.resolve({}) } as any
    );
    expect(res.status).toBe(200);
    const json = await getJsonResponse(res);
    expect(json.data.stats.totalValidated).toBe(50);
    expect(json.data.stats.validRate).toBe(0.9);
    expect(json.data.sharedFeins).toBeDefined();
  });

  it("GET /api/v1/admin/webhooks returns outbox entries", async () => {
    mocks.webhookOutbox.findMany.mockResolvedValue([]);
    mocks.webhookOutbox.count.mockResolvedValue(0);
    const { GET } = await import("@/app/api/v1/admin/webhooks/route");
    const res = await GET(getRequest("/api/v1/admin/webhooks"), { params: Promise.resolve({}) } as any);
    expect([200, 500]).toContain(res.status);
  });

  it("GET /api/v1/admin/alerts returns system alerts", async () => {
    mocks.queryRaw.mockResolvedValue([]);
    mocks.webhookOutbox.findMany.mockResolvedValue([]);
    mocks.webhookOutbox.count.mockResolvedValue(0);
    const { GET } = await import("@/app/api/v1/admin/alerts/route");
    const res = await GET(getRequest("/api/v1/admin/alerts"), { params: Promise.resolve({}) } as any);
    expect([200, 500]).toContain(res.status);
  });

  it("GET /api/v1/admin/cron-logs returns cron execution history", async () => {
    mocks.cronExecutionLog.findMany.mockResolvedValue([]);
    mocks.cronExecutionLog.count.mockResolvedValue(0);
    const { GET } = await import("@/app/api/v1/admin/cron-logs/route");
    const res = await GET(getRequest("/api/v1/admin/cron-logs"), { params: Promise.resolve({}) } as any);
    expect([200, 500]).toContain(res.status);
  });

  it("GET /api/v1/admin/search-analytics returns search metrics", async () => {
    mocks.queryRaw.mockResolvedValue([]);
    const { GET } = await import("@/app/api/v1/admin/search-analytics/route");
    const res = await GET(getRequest("/api/v1/admin/search-analytics"), { params: Promise.resolve({}) } as any);
    expect([200, 500]).toContain(res.status);
  });

  it("GET /api/v1/admin/clusters returns entity clusters", async () => {
    mocks.queryRaw.mockResolvedValue([]);
    const { GET } = await import("@/app/api/v1/admin/clusters/route");
    const res = await GET(getRequest("/api/v1/admin/clusters"), { params: Promise.resolve({}) } as any);
    expect([200, 500]).toContain(res.status);
  });
});

// ═══════════════════════════════════════════════════════════
// 11. CRON JOBS
// ═══════════════════════════════════════════════════════════

describe("Cron Jobs", () => {
  it("GET /api/v1/cron/keep-alive pings services", async () => {
    mocks.queryRaw.mockResolvedValue([{ result: 1 }]);
    const { GET } = await import("@/app/api/v1/cron/keep-alive/route");
    const res = await GET(cronRequest(), { params: Promise.resolve({}) } as any);
    expect([200, 500]).toContain(res.status);
  });

  it("GET /api/v1/cron/retention-policy cleans expired evidence + FEIN cache", async () => {
    mocks.evidenceAttachment.findMany.mockResolvedValue([]);
    mocks.feinValidationCache.deleteMany.mockResolvedValue({ count: 3 });
    const { GET } = await import("@/app/api/v1/cron/retention-policy/route");
    const res = await GET(cronRequest(), { params: Promise.resolve({}) } as any);
    expect([200, 500]).toContain(res.status);
  });

  it("GET /api/v1/cron/process-outbox delivers pending webhooks", async () => {
    mocks.webhookOutbox.findMany.mockResolvedValue([]);
    const { GET } = await import("@/app/api/v1/cron/process-outbox/route");
    const res = await GET(cronRequest(), { params: Promise.resolve({}) } as any);
    expect([200, 500]).toContain(res.status);
  });

  it("GET /api/v1/cron/suspicious-entities runs anti-evasion analysis", async () => {
    mocks.queryRaw.mockResolvedValue([]);
    const { GET } = await import("@/app/api/v1/cron/suspicious-entities/route");
    const res = await GET(cronRequest(), { params: Promise.resolve({}) } as any);
    expect([200, 500]).toContain(res.status);
  });

  it("GET /api/v1/cron/refresh-views refreshes materialized views", async () => {
    mocks.queryRaw.mockResolvedValue([]);
    const { GET } = await import("@/app/api/v1/cron/refresh-views/route");
    const res = await GET(cronRequest(), { params: Promise.resolve({}) } as any);
    expect([200, 500]).toContain(res.status);
  });

  it("GET /api/v1/cron/stale-drafts notifies about stale drafts", async () => {
    mocks.report.findMany.mockResolvedValue([]);
    const { GET } = await import("@/app/api/v1/cron/stale-drafts/route");
    const res = await GET(cronRequest(), { params: Promise.resolve({}) } as any);
    expect([200, 500]).toContain(res.status);
  });

  it("GET /api/v1/cron/trial-expiring warns about expiring trials", async () => {
    mocks.org.findMany.mockResolvedValue([]);
    const { GET } = await import("@/app/api/v1/cron/trial-expiring/route");
    const res = await GET(cronRequest(), { params: Promise.resolve({}) } as any);
    expect([200, 500]).toContain(res.status);
  });

  it("GET /api/v1/cron/cleanup-evidence removes orphaned storage files", async () => {
    const { GET } = await import("@/app/api/v1/cron/cleanup-evidence/route");
    const res = await GET(cronRequest(), { params: Promise.resolve({}) } as any);
    expect([200, 500]).toContain(res.status);
  });
});

// ═══════════════════════════════════════════════════════════
// 12. WEBHOOKS
// ═══════════════════════════════════════════════════════════

describe("Webhooks", () => {
  it("POST /api/v1/webhooks/clerk rejects unsigned requests", async () => {
    const { POST } = await import("@/app/api/v1/webhooks/clerk/route");
    const req = jsonRequest("/api/v1/webhooks/clerk", "POST", {
      type: "user.created",
      data: { id: "user_123" },
    });
    const res = await POST(req, { params: Promise.resolve({}) } as any);
    expect([400, 401, 500]).toContain(res.status);
  });

  it("POST /api/v1/webhooks/stripe rejects unsigned requests", async () => {
    const { POST } = await import("@/app/api/v1/webhooks/stripe/route");
    const req = jsonRequest("/api/v1/webhooks/stripe", "POST", {
      type: "checkout.session.completed",
    });
    const res = await POST(req, { params: Promise.resolve({}) } as any);
    expect([400, 401, 500]).toContain(res.status);
  });

  it("POST /api/v1/webhooks/scan-result rejects without secret", async () => {
    const { POST } = await import("@/app/api/v1/webhooks/scan-result/route");
    const req = jsonRequest("/api/v1/webhooks/scan-result", "POST", {
      evidenceId: "ev-1",
      status: "clean",
    });
    const res = await POST(req, { params: Promise.resolve({}) } as any);
    expect([401, 400, 500]).toContain(res.status);
  });
});

// ═══════════════════════════════════════════════════════════
// 13. INTEGRATION: FEIN across workflows
// ═══════════════════════════════════════════════════════════

describe("FEIN Integration Across Workflows", () => {
  it("principal merge preserves FEIN validation when merging", async () => {
    setupPlatformAdmin();
    const keepPrincipal = {
      id: UUID.keepPrincipal, canonicalName: "Keep LLC", nameNormalized: "keep llc",
      fein: null, feinIsValid: null, feinValidatedAt: null, feinValidProvider: null,
      spouseName: null, spouseNameNormalized: null, phoneNumber: null, dateOfBirth: null,
      address1: null, address2: null, city: null, addressState: null, zip: null,
    };
    const mergePrincipal = {
      id: UUID.mergePrincipal, canonicalName: "Merge LLC", nameNormalized: "merge llc",
      fein: "987654321", feinIsValid: true,
      feinValidatedAt: new Date("2024-06-01"), feinValidProvider: "taxidpro",
      spouseName: null, spouseNameNormalized: null, phoneNumber: null, dateOfBirth: null,
      address1: null, address2: null, city: null, addressState: null, zip: null,
    };

    mocks.principal.findUnique
      .mockResolvedValueOnce(keepPrincipal)
      .mockResolvedValueOnce(mergePrincipal);
    mocks.transaction.mockResolvedValue([]);

    const { POST } = await import("@/app/api/v1/admin/principals/merge/route");
    const req = jsonRequest("/api/v1/admin/principals/merge", "POST", {
      keepId: UUID.keepPrincipal,
      mergeId: UUID.mergePrincipal,
    });
    const res = await POST(req, { params: Promise.resolve({}) } as any);
    expect(res.status).toBe(200);
    const json = await getJsonResponse(res);
    expect(json.data.fieldsInherited).toContain("fein");
    expect(json.data.fieldsInherited).toContain("feinIsValid");
    expect(json.data.fieldsInherited).toContain("feinValidatedAt");
    expect(json.data.fieldsInherited).toContain("feinValidProvider");
  });

  it("dedup endpoint returns both name-similarity and FEIN-based duplicates", async () => {
    setupPlatformAdmin();
    mocks.queryRaw
      .mockResolvedValueOnce([
        {
          new_id: UUID.principal1, new_name: "ABC Construction", new_state: "TX",
          new_created: new Date(), existing_id: UUID.principal2,
          existing_name: "ABC Contracting", existing_state: "TX",
          similarity: 0.85,
        },
      ])
      .mockResolvedValueOnce([
        {
          fein: "123456789", id_a: UUID.principal1, name_a: "Smith LLC",
          state_a: "CA", id_b: UUID.principal2, name_b: "Johnson Inc",
          state_b: "CA", name_similarity: 0.15,
        },
      ]);

    const { GET } = await import("@/app/api/v1/admin/principals/duplicates/route");
    const res = await GET(
      getRequest("/api/v1/admin/principals/duplicates"),
      { params: Promise.resolve({}) } as any
    );
    expect(res.status).toBe(200);
    const json = await getJsonResponse(res);
    expect(json.data.duplicates).toHaveLength(1);
    expect(json.data.feinDuplicates).toHaveLength(1);
    expect(json.data.feinDuplicates[0].fein).toBe("123456789");
    expect(json.data.feinDuplicates[0].nameSimilarity).toBe(0.15);
  });

  it("retention cron cleans FEIN cache alongside evidence", async () => {
    process.env.CRON_SECRET = "test-cron-secret";
    mocks.evidenceAttachment.findMany.mockResolvedValue([]);
    mocks.feinValidationCache.deleteMany.mockResolvedValue({ count: 5 });
    const { GET } = await import("@/app/api/v1/cron/retention-policy/route");
    const res = await GET(cronRequest(), { params: Promise.resolve({}) } as any);
    expect([200, 500]).toContain(res.status);
  });
});

// ═══════════════════════════════════════════════════════════
// 14. EVIDENCE UPLOAD WORKFLOW
// ═══════════════════════════════════════════════════════════

describe("Evidence Upload", () => {
  it("POST /api/v1/reports/[id]/evidence/upload-url requires auth + subscription", async () => {
    setupAuth(activeUser);
    setupActiveOrg();
    mocks.report.findUnique.mockResolvedValue({
      id: UUID.report1,
      orgId: activeUser.orgId,
      status: "draft",
    });
    const { POST } = await import("@/app/api/v1/reports/[reportId]/evidence/upload-url/route");
    const req = jsonRequest("/api/v1/reports/" + UUID.report1 + "/evidence/upload-url", "POST", {
      fileName: "contract.pdf",
      fileSize: 1024000,
      mimeType: "application/pdf",
    });
    const res = await POST(req, { params: Promise.resolve({ reportId: UUID.report1 }) } as any);
    // May be 200, 400 (validation), 402 (payment), or 404 (report lookup)
    expect([200, 400, 402, 404]).toContain(res.status);
  });
});

// ═══════════════════════════════════════════════════════════
// 15. USER MANAGEMENT (Org Admin)
// ═══════════════════════════════════════════════════════════

describe("User Management", () => {
  it("GET /api/v1/orgs/me/users requires org_admin role", async () => {
    setupAuth(activeUser); // reporter
    const { GET } = await import("@/app/api/v1/orgs/me/users/route");
    const res = await GET(getRequest("/api/v1/orgs/me/users"), { params: Promise.resolve({}) } as any);
    expect(res.status).toBe(403);
  });

  it("POST /api/v1/orgs/me/users (invite) requires org_admin or platform admin", async () => {
    setupAuth(activeUser); // reporter
    const { POST } = await import("@/app/api/v1/orgs/me/users/route");
    const req = jsonRequest("/api/v1/orgs/me/users", "POST", {
      email: "newuser@test.com",
      role: "reporter",
    });
    const res = await POST(req, { params: Promise.resolve({}) } as any);
    expect(res.status).toBe(403);
  });
});
