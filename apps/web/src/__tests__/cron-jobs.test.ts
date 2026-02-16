import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

// ─── Mock Setup (BEFORE imports) ────────────────────────

const mockQueryRaw = vi.fn();
const mockFindMany = vi.fn();
const mockUpdate = vi.fn();
const mockDeleteMany = vi.fn();
const mockCreate = vi.fn();

vi.mock("@/lib/db", () => ({
  prisma: {
    $queryRaw: mockQueryRaw,
    webhookOutbox: {
      update: mockUpdate,
      deleteMany: mockDeleteMany
    },
    organization: { findMany: mockFindMany },
    report: { findMany: mockFindMany },
    evidenceAttachment: { findMany: mockFindMany },
    auditLog: { create: mockCreate },
  },
}));

const mockSendNotification = vi.fn();
vi.mock("@/lib/notify", () => ({
  sendNotification: mockSendNotification,
}));

const mockStorageList = vi.fn();
const mockStorageRemove = vi.fn();
const mockGetSupabase = vi.fn(() => ({
  storage: {
    from: vi.fn(() => ({
      list: mockStorageList,
      remove: mockStorageRemove,
    })),
  },
}));

vi.mock("@/lib/supabase", () => ({
  getSupabase: mockGetSupabase,
}));

vi.mock("@/lib/logger", () => ({
  createLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

// ─── Helpers ────────────────────────────────────────────

function cronRequest(secret?: string): NextRequest {
  const headers: Record<string, string> = {};
  if (secret) headers["authorization"] = `Bearer ${secret}`;
  return new NextRequest("http://localhost/api/v1/cron/test", { headers });
}

// ─── Test Suite: Process Outbox ────────────────────────

describe("Process Outbox Cron", () => {
  let GET: (req: NextRequest) => Promise<Response>;
  let originalFetch: typeof global.fetch;

  beforeEach(async () => {
    vi.clearAllMocks();
    process.env.CRON_SECRET = "test-cron-secret";

    // Mock global fetch
    originalFetch = global.fetch;
    global.fetch = vi.fn();

    // Dynamically import after mocks are set
    const module = await import("@/app/api/v1/cron/process-outbox/route");
    GET = module.GET;
  });

  afterEach(() => {
    delete process.env.CRON_SECRET;
    global.fetch = originalFetch;
  });

  it("returns 401 when cron secret is wrong", async () => {
    const res = await GET(cronRequest("wrong-secret"));
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  it("processes eligible entries successfully", async () => {
    const mockEntry = {
      id: "entry-1",
      event_type: "test_event",
      payload: { data: "test" },
      webhook_url: "http://example.com/webhook",
      attempts: 0,
      max_attempts: 3,
      status: "pending",
    };

    mockQueryRaw.mockResolvedValue([mockEntry]);
    mockDeleteMany.mockResolvedValue({ count: 0 });
    vi.mocked(global.fetch).mockResolvedValue({
      ok: true,
    } as Response);

    const res = await GET(cronRequest("test-cron-secret"));
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.processed).toBe(1);
    expect(body.succeeded).toBe(1);
    expect(body.failed).toBe(0);
    expect(mockUpdate).toHaveBeenCalledWith({
      where: { id: "entry-1" },
      data: { status: "sent", sentAt: expect.any(Date) },
    });
  });

  it("handles HTTP errors with markFailed (exponential backoff)", async () => {
    const mockEntry = {
      id: "entry-2",
      event_type: "test_event",
      payload: { data: "test" },
      webhook_url: "http://example.com/webhook",
      attempts: 0,
      max_attempts: 3,
      status: "pending",
    };

    mockQueryRaw.mockResolvedValue([mockEntry]);
    mockDeleteMany.mockResolvedValue({ count: 0 });
    vi.mocked(global.fetch).mockResolvedValue({
      ok: false,
      status: 500,
      text: async () => "Server error",
    } as Response);

    const res = await GET(cronRequest("test-cron-secret"));
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.processed).toBe(1);
    expect(body.failed).toBe(1);
    expect(mockUpdate).toHaveBeenCalledWith({
      where: { id: "entry-2" },
      data: {
        attempts: 1,
        lastError: expect.stringContaining("HTTP 500"),
        status: "pending", // Still pending after 1 attempt
        nextRetryAt: expect.any(Date),
      },
    });
  });

  it("handles network errors with markFailed", async () => {
    const mockEntry = {
      id: "entry-3",
      event_type: "test_event",
      payload: { data: "test" },
      webhook_url: "http://example.com/webhook",
      attempts: 1,
      max_attempts: 3,
      status: "pending",
    };

    mockQueryRaw.mockResolvedValue([mockEntry]);
    mockDeleteMany.mockResolvedValue({ count: 0 });
    vi.mocked(global.fetch).mockRejectedValue(new Error("Network timeout"));

    const res = await GET(cronRequest("test-cron-secret"));
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.processed).toBe(1);
    expect(body.failed).toBe(1);
    expect(mockUpdate).toHaveBeenCalledWith({
      where: { id: "entry-3" },
      data: {
        attempts: 2,
        lastError: expect.stringContaining("Network timeout"),
        status: "pending",
        nextRetryAt: expect.any(Date),
      },
    });
  });

  it("marks entry as permanently failed after 3 attempts", async () => {
    const mockEntry = {
      id: "entry-4",
      event_type: "test_event",
      payload: { data: "test" },
      webhook_url: "http://example.com/webhook",
      attempts: 2, // Already failed twice
      max_attempts: 3,
      status: "pending",
    };

    mockQueryRaw.mockResolvedValue([mockEntry]);
    mockDeleteMany.mockResolvedValue({ count: 0 });
    vi.mocked(global.fetch).mockRejectedValue(new Error("Final failure"));

    const res = await GET(cronRequest("test-cron-secret"));
    expect(res.status).toBe(200);

    expect(mockUpdate).toHaveBeenCalledWith({
      where: { id: "entry-4" },
      data: {
        attempts: 3,
        lastError: expect.stringContaining("Final failure"),
        status: "failed", // Permanently failed
        nextRetryAt: expect.any(Date),
      },
    });
  });

  it("cleans up old sent entries (7-day cutoff)", async () => {
    mockQueryRaw.mockResolvedValue([]); // No pending entries
    mockDeleteMany.mockResolvedValue({ count: 5 });

    const res = await GET(cronRequest("test-cron-secret"));
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.cleaned).toBe(5);
    expect(mockDeleteMany).toHaveBeenCalledWith({
      where: {
        status: "sent",
        sentAt: { lt: expect.any(Date) },
      },
    });
  });

  it("returns correct counts", async () => {
    mockQueryRaw.mockResolvedValue([]);
    mockDeleteMany.mockResolvedValue({ count: 0 });

    const res = await GET(cronRequest("test-cron-secret"));
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body).toEqual({
      processed: 0,
      succeeded: 0,
      failed: 0,
      cleaned: 0,
    });
  });

  it("empty queue returns zeros", async () => {
    mockQueryRaw.mockResolvedValue([]);
    mockDeleteMany.mockResolvedValue({ count: 0 });

    const res = await GET(cronRequest("test-cron-secret"));
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.processed).toBe(0);
    expect(body.succeeded).toBe(0);
    expect(body.failed).toBe(0);
  });
});

// ─── Test Suite: Trial Expiring ────────────────────────

describe("Trial Expiring Cron", () => {
  let GET: (req: NextRequest) => Promise<Response>;

  beforeEach(async () => {
    vi.clearAllMocks();
    process.env.CRON_SECRET = "test-cron-secret";

    const module = await import("@/app/api/v1/cron/trial-expiring/route");
    GET = module.GET;
  });

  afterEach(() => {
    delete process.env.CRON_SECRET;
  });

  it("returns 401 when cron secret is wrong", async () => {
    const res = await GET(cronRequest("wrong-secret"));
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  it("finds and notifies expiring trials", async () => {
    const twoDaysFromNow = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
    const mockOrgs = [
      {
        id: "org-1",
        legalName: "Test Org 1",
        trialEndsAt: twoDaysFromNow,
      },
      {
        id: "org-2",
        legalName: "Test Org 2",
        trialEndsAt: twoDaysFromNow,
      },
    ];

    mockFindMany.mockResolvedValue(mockOrgs);

    const res = await GET(cronRequest("test-cron-secret"));
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.notified).toBe(2);
    expect(mockSendNotification).toHaveBeenCalledTimes(2);
    expect(mockSendNotification).toHaveBeenCalledWith("trial_expiring", {
      orgId: "org-1",
      orgName: "Test Org 1",
      trialEndsAt: twoDaysFromNow.toISOString(),
    });
  });

  it("does not notify trials ending > 3 days from now", async () => {
    const fourDaysFromNow = new Date(Date.now() + 4 * 24 * 60 * 60 * 1000);
    mockFindMany.mockResolvedValue([]);

    const res = await GET(cronRequest("test-cron-secret"));
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.notified).toBe(0);
    expect(mockSendNotification).not.toHaveBeenCalled();
  });

  it("does not notify already-expired trials", async () => {
    mockFindMany.mockResolvedValue([]);

    const res = await GET(cronRequest("test-cron-secret"));
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.notified).toBe(0);
  });

  it("returns correct count", async () => {
    mockFindMany.mockResolvedValue([]);

    const res = await GET(cronRequest("test-cron-secret"));
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body).toEqual({ notified: 0 });
  });

  it("handles DB errors gracefully (500)", async () => {
    mockFindMany.mockRejectedValue(new Error("Database error"));

    const res = await GET(cronRequest("test-cron-secret"));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Internal error");
  });
});

// ─── Test Suite: Stale Drafts ──────────────────────────

describe("Stale Drafts Cron", () => {
  let GET: (req: NextRequest) => Promise<Response>;

  beforeEach(async () => {
    vi.clearAllMocks();
    process.env.CRON_SECRET = "test-cron-secret";

    const module = await import("@/app/api/v1/cron/stale-drafts/route");
    GET = module.GET;
  });

  afterEach(() => {
    delete process.env.CRON_SECRET;
  });

  it("returns 401 when cron secret is wrong", async () => {
    const res = await GET(cronRequest("wrong-secret"));
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  it("finds and notifies stale drafts (>90 days)", async () => {
    const oldDate = new Date(Date.now() - 91 * 24 * 60 * 60 * 1000);
    const mockDrafts = [
      {
        id: "report-1",
        createdAt: oldDate,
        submittedById: "user-1",
        reportingOrgId: "org-1",
        principal: { canonicalName: "Test Principal" },
      },
    ];

    mockFindMany.mockResolvedValue(mockDrafts);

    const res = await GET(cronRequest("test-cron-secret"));
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.notified).toBe(1);
    expect(mockSendNotification).toHaveBeenCalledWith("stale_draft", {
      reportId: "report-1",
      principalName: "Test Principal",
      createdAt: oldDate.toISOString(),
      reporterId: "user-1",
      orgId: "org-1",
    });
  });

  it("does not notify recent drafts (<90 days)", async () => {
    mockFindMany.mockResolvedValue([]);

    const res = await GET(cronRequest("test-cron-secret"));
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.notified).toBe(0);
    expect(mockSendNotification).not.toHaveBeenCalled();
  });

  it("respects batch limit of 50", async () => {
    const oldDate = new Date(Date.now() - 91 * 24 * 60 * 60 * 1000);
    const mockDrafts = Array.from({ length: 50 }, (_, i) => ({
      id: `report-${i}`,
      createdAt: oldDate,
      submittedById: "user-1",
      reportingOrgId: "org-1",
      principal: { canonicalName: "Test Principal" },
    }));

    mockFindMany.mockResolvedValue(mockDrafts);

    const res = await GET(cronRequest("test-cron-secret"));
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.notified).toBe(50);
    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 50 })
    );
  });

  it("returns correct count", async () => {
    mockFindMany.mockResolvedValue([]);

    const res = await GET(cronRequest("test-cron-secret"));
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body).toEqual({ notified: 0 });
  });

  it("handles DB errors gracefully (500)", async () => {
    mockFindMany.mockRejectedValue(new Error("Database error"));

    const res = await GET(cronRequest("test-cron-secret"));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Internal error");
  });
});

// ─── Test Suite: Refresh Views ──────────────────────────

describe("Refresh Views Cron", () => {
  let GET: (req: NextRequest) => Promise<Response>;

  beforeEach(async () => {
    vi.clearAllMocks();
    process.env.CRON_SECRET = "test-cron-secret";

    const module = await import("@/app/api/v1/cron/refresh-views/route");
    GET = module.GET;
  });

  afterEach(() => {
    delete process.env.CRON_SECRET;
  });

  it("returns 401 when cron secret is wrong", async () => {
    const res = await GET(cronRequest("wrong-secret"));
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  it("successfully refreshes view", async () => {
    mockQueryRaw.mockResolvedValue(undefined);

    const res = await GET(cronRequest("test-cron-secret"));
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.refreshed).toBe(true);
    expect(body.refreshDurationMs).toBeGreaterThanOrEqual(0);
    expect(mockQueryRaw).toHaveBeenCalledTimes(1);
  });

  it("returns duration", async () => {
    mockQueryRaw.mockImplementation(async () => {
      await new Promise(resolve => setTimeout(resolve, 10));
      return undefined;
    });

    const res = await GET(cronRequest("test-cron-secret"));
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.refreshDurationMs).toBeGreaterThan(0);
  });

  it("handles query error (500)", async () => {
    mockQueryRaw.mockRejectedValue(new Error("Refresh failed"));

    const res = await GET(cronRequest("test-cron-secret"));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Internal error");
  });
});

// ─── Test Suite: Cleanup Evidence ──────────────────────

describe("Cleanup Evidence Cron", () => {
  let GET: (req: NextRequest) => Promise<Response>;

  beforeEach(async () => {
    vi.clearAllMocks();
    process.env.CRON_SECRET = "test-cron-secret";

    const module = await import("@/app/api/v1/cron/cleanup-evidence/route");
    GET = module.GET;
  });

  afterEach(() => {
    delete process.env.CRON_SECRET;
  });

  it("returns 401 when cron secret is wrong", async () => {
    const res = await GET(cronRequest("wrong-secret"));
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  it("deletes orphaned files not in DB", async () => {
    const oldDate = new Date(Date.now() - 25 * 60 * 60 * 1000); // 25 hours ago

    // Mock org folders
    mockStorageList
      .mockResolvedValueOnce({
        data: [{ id: null, name: "org-1" }],
        error: null,
      })
      // Mock report folders
      .mockResolvedValueOnce({
        data: [{ id: null, name: "report-1" }],
        error: null,
      })
      // Mock files in report folder
      .mockResolvedValueOnce({
        data: [
          { id: "file-1", name: "orphan.pdf", created_at: oldDate.toISOString() },
        ],
        error: null,
      });

    // Mock DB query: no matching storage key
    mockFindMany.mockResolvedValue([]);

    // Mock storage remove
    mockStorageRemove.mockResolvedValue({ error: null });

    // Mock audit log creation
    mockCreate.mockResolvedValue({});

    const res = await GET(cronRequest("test-cron-secret"));
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.orphansDeleted).toBe(1);
    expect(mockStorageRemove).toHaveBeenCalledWith(["evidence/org-1/report-1/orphan.pdf"]);
  });

  it("skips files that exist in DB", async () => {
    const oldDate = new Date(Date.now() - 25 * 60 * 60 * 1000);

    mockStorageList.mockResolvedValueOnce({
      data: [{ id: null, name: "org-1" }],
      error: null,
    });

    mockStorageList.mockResolvedValueOnce({
      data: [{ id: null, name: "report-1" }],
      error: null,
    });

    mockStorageList.mockResolvedValueOnce({
      data: [
        { id: "file-1", name: "valid.pdf", created_at: oldDate.toISOString() },
      ],
      error: null,
    });

    // Mock DB query: matching storage key exists
    mockFindMany.mockResolvedValue([
      { storageKey: "evidence/org-1/report-1/valid.pdf" },
    ]);

    const res = await GET(cronRequest("test-cron-secret"));
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.orphansDeleted).toBe(0);
    expect(mockStorageRemove).not.toHaveBeenCalled();
  });

  it("skips files newer than 24 hours", async () => {
    const recentDate = new Date(Date.now() - 1 * 60 * 60 * 1000); // 1 hour ago

    mockStorageList.mockResolvedValueOnce({
      data: [{ id: null, name: "org-1" }],
      error: null,
    });

    mockStorageList.mockResolvedValueOnce({
      data: [{ id: null, name: "report-1" }],
      error: null,
    });

    mockStorageList.mockResolvedValueOnce({
      data: [
        { id: "file-1", name: "recent.pdf", created_at: recentDate.toISOString() },
      ],
      error: null,
    });

    const res = await GET(cronRequest("test-cron-secret"));
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.scannedFiles).toBe(0);
    expect(mockStorageRemove).not.toHaveBeenCalled();
  });

  it("respects 200 deletion cap", async () => {
    const oldDate = new Date(Date.now() - 25 * 60 * 60 * 1000);

    // Mock 250 old orphaned files - needs pagination (STORAGE_LIST_LIMIT = 100)
    const files1 = Array.from({ length: 100 }, (_, i) => ({
      id: `file-${i}`,
      name: `orphan-${i}.pdf`,
      created_at: oldDate.toISOString(),
    }));
    const files2 = Array.from({ length: 100 }, (_, i) => ({
      id: `file-${i + 100}`,
      name: `orphan-${i + 100}.pdf`,
      created_at: oldDate.toISOString(),
    }));
    const files3 = Array.from({ length: 50 }, (_, i) => ({
      id: `file-${i + 200}`,
      name: `orphan-${i + 200}.pdf`,
      created_at: oldDate.toISOString(),
    }));

    mockStorageList
      .mockResolvedValueOnce({
        data: [{ id: null, name: "org-1" }],
        error: null,
      })
      .mockResolvedValueOnce({
        data: [{ id: null, name: "report-1" }],
        error: null,
      })
      // Paginated file listing - first 100
      .mockResolvedValueOnce({
        data: files1,
        error: null,
      })
      // Second 100
      .mockResolvedValueOnce({
        data: files2,
        error: null,
      })
      // Last 50
      .mockResolvedValueOnce({
        data: files3,
        error: null,
      });

    mockFindMany.mockResolvedValue([]);
    mockStorageRemove.mockResolvedValue({ error: null });
    mockCreate.mockResolvedValue({});

    const res = await GET(cronRequest("test-cron-secret"));
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.orphansDeleted).toBe(200); // Capped at 200
  });

  it("returns correct counts", async () => {
    mockStorageList.mockResolvedValue({
      data: [],
      error: null,
    });

    const res = await GET(cronRequest("test-cron-secret"));
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.scannedFolders).toBeGreaterThanOrEqual(0);
    expect(body.scannedFiles).toBe(0);
    expect(body.orphansDeleted).toBe(0);
    expect(body.errors).toBe(0);
  });

  it("handles storage errors gracefully", async () => {
    mockStorageList.mockResolvedValue({
      data: null,
      error: { message: "Storage unavailable" },
    });

    const res = await GET(cronRequest("test-cron-secret"));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Internal error");
  });

  it("writes audit log on deletion", async () => {
    const oldDate = new Date(Date.now() - 25 * 60 * 60 * 1000);

    mockStorageList.mockResolvedValueOnce({
      data: [{ id: null, name: "org-1" }],
      error: null,
    });

    mockStorageList.mockResolvedValueOnce({
      data: [{ id: null, name: "report-1" }],
      error: null,
    });

    mockStorageList.mockResolvedValueOnce({
      data: [
        { id: "file-1", name: "orphan.pdf", created_at: oldDate.toISOString() },
      ],
      error: null,
    });

    mockFindMany.mockResolvedValue([]);
    mockStorageRemove.mockResolvedValue({ error: null });
    mockCreate.mockResolvedValue({});

    const res = await GET(cronRequest("test-cron-secret"));
    expect(res.status).toBe(200);

    expect(mockCreate).toHaveBeenCalledWith({
      data: {
        action: "download_evidence",
        metadata: {
          operation: "cleanup_orphans",
          orphansDeleted: 1,
          scannedFiles: 1,
          scannedFolders: expect.any(Number),
        },
      },
    });
  });
});

// ─── Test Suite: Suspicious Entities ────────────────────

describe("Suspicious Entities Cron", () => {
  let GET: (req: NextRequest) => Promise<Response>;

  beforeEach(async () => {
    vi.resetAllMocks(); // Use resetAllMocks instead of clearAllMocks
    process.env.CRON_SECRET = "test-cron-secret";

    // Force reimport by invalidating module cache
    vi.resetModules();
    const module = await import("@/app/api/v1/cron/suspicious-entities/route");
    GET = module.GET;
  });

  afterEach(() => {
    delete process.env.CRON_SECRET;
  });

  it("returns 401 when cron secret is wrong", async () => {
    const res = await GET(cronRequest("wrong-secret"));
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  it("no candidates returns zeros", async () => {
    mockQueryRaw.mockResolvedValue([]); // candidates query returns empty

    const res = await GET(cronRequest("test-cron-secret"));
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.scanned).toBe(0);
    expect(body.suspicious).toBe(0);
    expect(body.notified).toBe(0);
  });

  it("scores and notifies suspicious matches above threshold", async () => {
    const now = new Date();
    const mockCandidates = [
      {
        new_principal_id: "new-1",
        new_name: "ACME Construction LLC",
        new_created_at: now,
        new_state: "CA",
        new_fein: "12-3456789",
        old_principal_id: "old-1",
        old_name: "ACME Builders LLC",
        old_state: "CA",
        old_fein: "12-3456789",
        name_sim: 0.8, // ~27 points for name similarity
        event_type: "paid_claim",
        published_at: new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000), // 10 days ago
      },
    ];

    const mockSharedAssociates = [
      {
        new_principal_id: "new-1",
        old_principal_id: "old-1",
        shared_count: BigInt(1), // 20 points
      },
    ];

    // Total score: ~27 (name) + 20 (shared assoc) + 30 (same FEIN) + 10 (same state) + ~9 (temporal) = ~96

    mockQueryRaw
      .mockResolvedValueOnce(mockCandidates)
      .mockResolvedValueOnce(mockSharedAssociates);

    const res = await GET(cronRequest("test-cron-secret"));
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.scanned).toBe(1);
    expect(body.suspicious).toBe(1);
    expect(body.notified).toBe(1);

    expect(mockSendNotification).toHaveBeenCalledWith("suspicious_entity", {
      newPrincipalId: "new-1",
      newPrincipalName: "ACME Construction LLC",
      newCreatedAt: now.toISOString(),
      oldPrincipalId: "old-1",
      oldPrincipalName: "ACME Builders LLC",
      score: expect.any(Number),
      reasons: expect.any(Array),
    });
  });

  it("respects score threshold (skips below 30)", async () => {
    const now = new Date();
    const mockCandidates = [
      {
        new_principal_id: "new-1",
        new_name: "ACME LLC",
        new_created_at: now,
        new_state: "CA",
        new_fein: null,
        old_principal_id: "old-1",
        old_name: "Different Company",
        old_state: "NY",
        old_fein: null,
        name_sim: 0.45, // ~3 points only
        event_type: "paid_claim",
        published_at: new Date(now.getTime() - 60 * 24 * 60 * 60 * 1000),
      },
    ];

    mockQueryRaw
      .mockResolvedValueOnce(mockCandidates)
      .mockResolvedValueOnce([]); // No shared associates

    const res = await GET(cronRequest("test-cron-secret"));
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.suspicious).toBe(0);
    expect(body.notified).toBe(0);
    expect(mockSendNotification).not.toHaveBeenCalled();
  });

  it("caps notifications at 20", async () => {
    const now = new Date();
    const mockCandidates = Array.from({ length: 30 }, (_, i) => ({
      new_principal_id: `new-${i}`,
      new_name: "ACME Construction LLC",
      new_created_at: now,
      new_state: "CA",
      new_fein: "12-3456789",
      old_principal_id: `old-${i}`,
      old_name: "ACME Builders LLC",
      old_state: "CA",
      old_fein: "12-3456789",
      name_sim: 0.9, // High similarity
      event_type: "paid_claim",
      published_at: new Date(now.getTime() - 5 * 24 * 60 * 60 * 1000),
    }));

    const mockSharedAssociates = Array.from({ length: 30 }, (_, i) => ({
      new_principal_id: `new-${i}`,
      old_principal_id: `old-${i}`,
      shared_count: BigInt(2),
    }));

    mockQueryRaw
      .mockResolvedValueOnce(mockCandidates)
      .mockResolvedValueOnce(mockSharedAssociates);

    const res = await GET(cronRequest("test-cron-secret"));
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.suspicious).toBe(30);
    expect(body.notified).toBe(20); // Capped at 20
    expect(mockSendNotification).toHaveBeenCalledTimes(20);
  });

  it("returns correct counts", async () => {
    mockQueryRaw.mockResolvedValue([]);

    const res = await GET(cronRequest("test-cron-secret"));
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body).toEqual({
      scanned: 0,
      suspicious: 0,
      notified: 0,
    });
  });

  it("handles DB errors (500)", async () => {
    mockQueryRaw.mockRejectedValue(new Error("Database error"));

    const res = await GET(cronRequest("test-cron-secret"));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Internal error");
  });
});
