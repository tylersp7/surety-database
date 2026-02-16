import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

// ─── Mocks ──────────────────────────────────────────────

vi.mock("@/lib/auth", () => ({
  resolveUser: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  prisma: {
    report: {
      findFirst: vi.fn(),
      update: vi.fn(),
    },
    reportVersion: {
      findFirst: vi.fn(),
      create: vi.fn(),
    },
    organization: {
      findUnique: vi.fn(),
    },
    webhookOutbox: {
      create: vi.fn(),
    },
    $transaction: vi.fn(),
  },
  refreshReportSummaries: vi.fn(),
}));

vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(),
}));

vi.mock("@/lib/notify", () => ({
  sendNotification: vi.fn(),
}));

vi.mock("@/lib/serialize", () => ({
  serializeReport: vi.fn((r: unknown) => r),
  bigIntSafeJson: vi.fn((r: unknown) => r),
}));

vi.mock("@/lib/logger", () => ({
  createLogger: vi.fn(() => ({
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
    debug: vi.fn(),
  })),
}));

import { resolveUser } from "@/lib/auth";
import { prisma, refreshReportSummaries } from "@/lib/db";
import { logAudit } from "@/lib/audit";
import { sendNotification } from "@/lib/notify";
import type { RequestUser } from "@surety/shared";

// ─── Helpers ────────────────────────────────────────────

function makeUser(overrides: Partial<RequestUser> = {}): RequestUser {
  return {
    userId: "user-123",
    orgId: "org-456",
    orgVerified: true,
    role: "org_admin",
    ...overrides,
  };
}

function makeReport(overrides: Record<string, unknown> = {}) {
  return {
    id: "report-001",
    reportingOrgId: "org-456",
    submittedById: "user-789",
    status: "draft",
    bondType: "contract_performance",
    eventType: "paid_claim",
    jurisdictionState: "CA",
    eventDate: new Date("2024-01-15"),
    bondAmountCents: 100000,
    claimPaidCents: 50000,
    outstandingBalanceCents: null,
    narrativeSummary: null,
    bondNumber: null,
    internalClaimId: null,
    publishedAt: null,
    approvedById: null,
    retractedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function fakeRequest(
  url = "http://localhost/api/v1/reports/report-001/submit",
  method = "POST"
): NextRequest {
  return new NextRequest(new URL(url), { method });
}

const fakeCtx = {
  params: Promise.resolve({ reportId: "report-001" }),
};

/**
 * Set up mocks so that auth guards pass through.
 * The route handlers use withAuth -> withVerifiedOrg -> withActiveSubscription -> withRoles.
 * We mock resolveUser to return a valid user and organization.findUnique for subscription.
 */
function setupAuthMocks(user?: RequestUser) {
  const u = user ?? makeUser();
  vi.mocked(resolveUser).mockResolvedValue(u);
  // withActiveSubscription queries the org
  vi.mocked(prisma.organization.findUnique).mockResolvedValue({
    subscriptionStatus: "active",
    trialEndsAt: null,
  } as any);
  return u;
}

// ─── Tests ──────────────────────────────────────────────

describe("Report State Transitions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // ─── Submit: draft → pending_approval ──────────────────

  describe("POST /reports/:reportId/submit (draft -> pending_approval)", () => {
    let POST: (req: NextRequest, ctx: any) => Promise<Response>;

    beforeEach(async () => {
      const mod = await import(
        "@/app/api/v1/reports/[reportId]/submit/route"
      );
      POST = mod.POST;
    });

    it("returns 404 when report is not found", async () => {
      setupAuthMocks();
      vi.mocked(prisma.report.findFirst).mockResolvedValue(null);

      const res = await POST(fakeRequest(), fakeCtx);
      expect(res.status).toBe(404);

      const body = await res.json();
      expect(body.error.code).toBe("NOT_FOUND");
    });

    it("returns 404 when report belongs to a different org", async () => {
      setupAuthMocks();
      vi.mocked(prisma.report.findFirst).mockResolvedValue(null);
      // findFirst with { reportingOrgId: user.orgId } will return null
      // if the org doesn't match, so we just test that null → 404

      const res = await POST(fakeRequest(), fakeCtx);
      expect(res.status).toBe(404);

      const body = await res.json();
      expect(body.error.code).toBe("NOT_FOUND");
    });

    it("returns 409 when report status is not 'draft'", async () => {
      setupAuthMocks();
      vi.mocked(prisma.report.findFirst).mockResolvedValue(
        makeReport({ status: "published" }) as any
      );

      const res = await POST(fakeRequest(), fakeCtx);
      expect(res.status).toBe(409);

      const body = await res.json();
      expect(body.error.code).toBe("INVALID_STATUS");
      expect(body.error.message).toContain("draft");
      expect(body.error.message).toContain("published");
    });

    it("returns 409 when report is already pending_approval", async () => {
      setupAuthMocks();
      vi.mocked(prisma.report.findFirst).mockResolvedValue(
        makeReport({ status: "pending_approval" }) as any
      );

      const res = await POST(fakeRequest(), fakeCtx);
      expect(res.status).toBe(409);

      const body = await res.json();
      expect(body.error.code).toBe("INVALID_STATUS");
    });

    it("returns 409 when report is retracted", async () => {
      setupAuthMocks();
      vi.mocked(prisma.report.findFirst).mockResolvedValue(
        makeReport({ status: "retracted" }) as any
      );

      const res = await POST(fakeRequest(), fakeCtx);
      expect(res.status).toBe(409);

      const body = await res.json();
      expect(body.error.code).toBe("INVALID_STATUS");
    });

    it("succeeds when status is 'draft' and transitions to pending_approval", async () => {
      setupAuthMocks();
      const report = makeReport({ status: "draft" });
      vi.mocked(prisma.report.findFirst).mockResolvedValue(report as any);
      vi.mocked(prisma.report.update).mockResolvedValue(
        makeReport({ status: "pending_approval" }) as any
      );

      const res = await POST(fakeRequest(), fakeCtx);
      expect(res.status).toBe(200);

      const body = await res.json();
      expect(body.data.status).toBe("pending_approval");
      expect(body.data.reportId).toBe("report-001");
    });

    it("calls prisma.report.update with correct status", async () => {
      setupAuthMocks();
      vi.mocked(prisma.report.findFirst).mockResolvedValue(
        makeReport({ status: "draft" }) as any
      );
      vi.mocked(prisma.report.update).mockResolvedValue(
        makeReport({ status: "pending_approval" }) as any
      );

      await POST(fakeRequest(), fakeCtx);

      expect(prisma.report.update).toHaveBeenCalledWith({
        where: { id: "report-001" },
        data: { status: "pending_approval" },
      });
    });

    it("calls logAudit and refreshReportSummaries on success", async () => {
      setupAuthMocks();
      vi.mocked(prisma.report.findFirst).mockResolvedValue(
        makeReport({ status: "draft" }) as any
      );
      vi.mocked(prisma.report.update).mockResolvedValue(
        makeReport({ status: "pending_approval" }) as any
      );

      await POST(fakeRequest(), fakeCtx);

      expect(logAudit).toHaveBeenCalledOnce();
      expect(refreshReportSummaries).toHaveBeenCalledOnce();
    });

    it("does not call update when status check fails", async () => {
      setupAuthMocks();
      vi.mocked(prisma.report.findFirst).mockResolvedValue(
        makeReport({ status: "published" }) as any
      );

      await POST(fakeRequest(), fakeCtx);

      expect(prisma.report.update).not.toHaveBeenCalled();
    });
  });

  // ─── Approve: pending_approval → published ─────────────

  describe("POST /reports/:reportId/approve (pending_approval -> published)", () => {
    let POST: (req: NextRequest, ctx: any) => Promise<Response>;

    beforeEach(async () => {
      const mod = await import(
        "@/app/api/v1/reports/[reportId]/approve/route"
      );
      POST = mod.POST;
    });

    it("returns 404 when report is not found", async () => {
      setupAuthMocks();
      vi.mocked(prisma.report.findFirst).mockResolvedValue(null);

      const res = await POST(fakeRequest(), fakeCtx);
      expect(res.status).toBe(404);

      const body = await res.json();
      expect(body.error.code).toBe("NOT_FOUND");
    });

    it("returns 409 when report status is 'draft'", async () => {
      setupAuthMocks();
      vi.mocked(prisma.report.findFirst).mockResolvedValue(
        makeReport({ status: "draft" }) as any
      );

      const res = await POST(fakeRequest(), fakeCtx);
      expect(res.status).toBe(409);

      const body = await res.json();
      expect(body.error.code).toBe("INVALID_STATUS");
      expect(body.error.message).toContain("pending_approval");
    });

    it("returns 409 when report status is 'published'", async () => {
      setupAuthMocks();
      vi.mocked(prisma.report.findFirst).mockResolvedValue(
        makeReport({ status: "published" }) as any
      );

      const res = await POST(fakeRequest(), fakeCtx);
      expect(res.status).toBe(409);

      const body = await res.json();
      expect(body.error.code).toBe("INVALID_STATUS");
    });

    it("returns 409 when report status is 'retracted'", async () => {
      setupAuthMocks();
      vi.mocked(prisma.report.findFirst).mockResolvedValue(
        makeReport({ status: "retracted" }) as any
      );

      const res = await POST(fakeRequest(), fakeCtx);
      expect(res.status).toBe(409);

      const body = await res.json();
      expect(body.error.code).toBe("INVALID_STATUS");
    });

    it("succeeds when status is 'pending_approval' and transitions to published", async () => {
      setupAuthMocks();
      const report = makeReport({ status: "pending_approval" });
      const publishedAt = new Date("2025-06-15T12:00:00Z");
      vi.mocked(prisma.report.findFirst).mockResolvedValue(report as any);
      vi.mocked(prisma.report.update).mockResolvedValue(
        makeReport({
          status: "published",
          approvedById: "user-123",
          publishedAt,
        }) as any
      );

      const res = await POST(fakeRequest(), fakeCtx);
      expect(res.status).toBe(200);

      const body = await res.json();
      expect(body.data.status).toBe("published");
      expect(body.data.reportId).toBe("report-001");
      expect(body.data.publishedAt).toBeDefined();
    });

    it("sets approvedById and publishedAt in the update call", async () => {
      const user = setupAuthMocks();
      vi.mocked(prisma.report.findFirst).mockResolvedValue(
        makeReport({ status: "pending_approval" }) as any
      );
      vi.mocked(prisma.report.update).mockResolvedValue(
        makeReport({ status: "published" }) as any
      );

      await POST(fakeRequest(), fakeCtx);

      expect(prisma.report.update).toHaveBeenCalledWith({
        where: { id: "report-001" },
        data: expect.objectContaining({
          status: "published",
          approvedById: user.userId,
          publishedAt: expect.any(Date),
        }),
      });
    });

    it("triggers report_approved notification on success", async () => {
      setupAuthMocks();
      vi.mocked(prisma.report.findFirst).mockResolvedValue(
        makeReport({ status: "pending_approval", submittedById: "user-789" }) as any
      );
      vi.mocked(prisma.report.update).mockResolvedValue(
        makeReport({ status: "published", publishedAt: new Date() }) as any
      );

      await POST(fakeRequest(), fakeCtx);

      expect(sendNotification).toHaveBeenCalledWith(
        "report_approved",
        expect.objectContaining({
          reportId: "report-001",
          submittedById: "user-789",
          orgId: "org-456",
        })
      );
    });

    it("calls logAudit and refreshReportSummaries on success", async () => {
      setupAuthMocks();
      vi.mocked(prisma.report.findFirst).mockResolvedValue(
        makeReport({ status: "pending_approval" }) as any
      );
      vi.mocked(prisma.report.update).mockResolvedValue(
        makeReport({ status: "published" }) as any
      );

      await POST(fakeRequest(), fakeCtx);

      expect(logAudit).toHaveBeenCalledOnce();
      expect(refreshReportSummaries).toHaveBeenCalledOnce();
    });

    it("does not call update when status check fails", async () => {
      setupAuthMocks();
      vi.mocked(prisma.report.findFirst).mockResolvedValue(
        makeReport({ status: "draft" }) as any
      );

      await POST(fakeRequest(), fakeCtx);

      expect(prisma.report.update).not.toHaveBeenCalled();
      expect(sendNotification).not.toHaveBeenCalled();
    });
  });

  // ─── Retract: published/amended → retracted ────────────

  describe("POST /reports/:reportId/retract (published|amended -> retracted)", () => {
    let POST: (req: NextRequest, ctx: any) => Promise<Response>;

    beforeEach(async () => {
      const mod = await import(
        "@/app/api/v1/reports/[reportId]/retract/route"
      );
      POST = mod.POST;
    });

    it("returns 404 when report is not found", async () => {
      setupAuthMocks();
      vi.mocked(prisma.report.findFirst).mockResolvedValue(null);

      const res = await POST(fakeRequest(), fakeCtx);
      expect(res.status).toBe(404);

      const body = await res.json();
      expect(body.error.code).toBe("NOT_FOUND");
    });

    it("returns 409 when report status is 'draft'", async () => {
      setupAuthMocks();
      vi.mocked(prisma.report.findFirst).mockResolvedValue(
        makeReport({ status: "draft" }) as any
      );

      const res = await POST(fakeRequest(), fakeCtx);
      expect(res.status).toBe(409);

      const body = await res.json();
      expect(body.error.code).toBe("INVALID_STATUS");
      expect(body.error.message).toContain("published/amended");
    });

    it("returns 409 when report status is 'pending_approval'", async () => {
      setupAuthMocks();
      vi.mocked(prisma.report.findFirst).mockResolvedValue(
        makeReport({ status: "pending_approval" }) as any
      );

      const res = await POST(fakeRequest(), fakeCtx);
      expect(res.status).toBe(409);

      const body = await res.json();
      expect(body.error.code).toBe("INVALID_STATUS");
    });

    it("returns 409 when report is already retracted", async () => {
      setupAuthMocks();
      vi.mocked(prisma.report.findFirst).mockResolvedValue(
        makeReport({ status: "retracted" }) as any
      );

      const res = await POST(fakeRequest(), fakeCtx);
      expect(res.status).toBe(409);

      const body = await res.json();
      expect(body.error.code).toBe("INVALID_STATUS");
    });

    it("succeeds when status is 'published'", async () => {
      setupAuthMocks();
      vi.mocked(prisma.report.findFirst).mockResolvedValue(
        makeReport({ status: "published" }) as any
      );
      vi.mocked(prisma.report.update).mockResolvedValue(
        makeReport({ status: "retracted", retractedAt: new Date() }) as any
      );

      const res = await POST(fakeRequest(), fakeCtx);
      expect(res.status).toBe(200);

      const body = await res.json();
      expect(body.data.status).toBe("retracted");
      expect(body.data.reportId).toBe("report-001");
    });

    it("succeeds when status is 'amended'", async () => {
      setupAuthMocks();
      vi.mocked(prisma.report.findFirst).mockResolvedValue(
        makeReport({ status: "amended" }) as any
      );
      vi.mocked(prisma.report.update).mockResolvedValue(
        makeReport({ status: "retracted", retractedAt: new Date() }) as any
      );

      const res = await POST(fakeRequest(), fakeCtx);
      expect(res.status).toBe(200);

      const body = await res.json();
      expect(body.data.status).toBe("retracted");
    });

    it("sets retractedAt in the update call", async () => {
      setupAuthMocks();
      vi.mocked(prisma.report.findFirst).mockResolvedValue(
        makeReport({ status: "published" }) as any
      );
      vi.mocked(prisma.report.update).mockResolvedValue(
        makeReport({ status: "retracted" }) as any
      );

      await POST(fakeRequest(), fakeCtx);

      expect(prisma.report.update).toHaveBeenCalledWith({
        where: { id: "report-001" },
        data: expect.objectContaining({
          status: "retracted",
          retractedAt: expect.any(Date),
        }),
      });
    });

    it("calls logAudit and refreshReportSummaries on success", async () => {
      setupAuthMocks();
      vi.mocked(prisma.report.findFirst).mockResolvedValue(
        makeReport({ status: "published" }) as any
      );
      vi.mocked(prisma.report.update).mockResolvedValue(
        makeReport({ status: "retracted" }) as any
      );

      await POST(fakeRequest(), fakeCtx);

      expect(logAudit).toHaveBeenCalledOnce();
      expect(refreshReportSummaries).toHaveBeenCalledOnce();
    });

    it("does not call update when status check fails", async () => {
      setupAuthMocks();
      vi.mocked(prisma.report.findFirst).mockResolvedValue(
        makeReport({ status: "draft" }) as any
      );

      await POST(fakeRequest(), fakeCtx);

      expect(prisma.report.update).not.toHaveBeenCalled();
    });
  });

  // ─── Update (PATCH): draft stays draft, published → amended ────

  describe("PATCH /reports/:reportId (update report)", () => {
    let PATCH: (req: NextRequest, ctx: any) => Promise<Response>;

    beforeEach(async () => {
      const mod = await import("@/app/api/v1/reports/[reportId]/route");
      PATCH = mod.PATCH;
    });

    const validUpdateBody = {
      bondType: "contract_payment",
      narrativeSummary: "Updated narrative",
      changeSummary: "Fixed bond type",
    };

    function fakePatchRequest(body: Record<string, unknown> = validUpdateBody) {
      return new NextRequest(
        new URL("http://localhost/api/v1/reports/report-001"),
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      );
    }

    it("returns 404 when report is not found", async () => {
      setupAuthMocks();
      vi.mocked(prisma.report.findFirst).mockResolvedValue(null);

      const res = await PATCH(fakePatchRequest(), fakeCtx);
      expect(res.status).toBe(404);

      const body = await res.json();
      expect(body.error.code).toBe("NOT_FOUND");
    });

    it("returns 409 when report status is 'retracted'", async () => {
      setupAuthMocks();
      vi.mocked(prisma.report.findFirst).mockResolvedValue(
        makeReport({ status: "retracted" }) as any
      );

      const res = await PATCH(fakePatchRequest(), fakeCtx);
      expect(res.status).toBe(409);

      const body = await res.json();
      expect(body.error.code).toBe("INVALID_STATUS");
      expect(body.error.message).toContain("retracted");
    });

    it("returns 409 when report status is 'pending_approval'", async () => {
      setupAuthMocks();
      vi.mocked(prisma.report.findFirst).mockResolvedValue(
        makeReport({ status: "pending_approval" }) as any
      );

      const res = await PATCH(fakePatchRequest(), fakeCtx);
      expect(res.status).toBe(409);

      const body = await res.json();
      expect(body.error.code).toBe("INVALID_STATUS");
      expect(body.error.message).toContain("pending_approval");
    });

    it("returns 409 when report status is 'amended'", async () => {
      setupAuthMocks();
      vi.mocked(prisma.report.findFirst).mockResolvedValue(
        makeReport({ status: "amended" }) as any
      );

      const res = await PATCH(fakePatchRequest(), fakeCtx);
      expect(res.status).toBe(409);

      const body = await res.json();
      expect(body.error.code).toBe("INVALID_STATUS");
    });

    it("keeps 'draft' status when editing a draft report", async () => {
      setupAuthMocks();
      const report = makeReport({ status: "draft" });
      vi.mocked(prisma.report.findFirst).mockResolvedValue(report as any);
      vi.mocked(prisma.reportVersion.findFirst).mockResolvedValue(null);

      const updatedReport = makeReport({
        status: "draft",
        bondType: "contract_payment",
      });
      vi.mocked(prisma.$transaction).mockResolvedValue([updatedReport]);

      const res = await PATCH(fakePatchRequest(), fakeCtx);
      expect(res.status).toBe(200);

      // Verify the transaction was called
      expect(prisma.$transaction).toHaveBeenCalledOnce();

      // Check that report.update was called with status: "draft"
      expect(prisma.report.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: "draft",
          }),
        })
      );
    });

    it("changes status from 'published' to 'amended'", async () => {
      setupAuthMocks();
      const report = makeReport({ status: "published" });
      vi.mocked(prisma.report.findFirst).mockResolvedValue(report as any);
      vi.mocked(prisma.reportVersion.findFirst).mockResolvedValue(null);

      const updatedReport = makeReport({
        status: "amended",
        bondType: "contract_payment",
      });
      vi.mocked(prisma.$transaction).mockResolvedValue([updatedReport]);

      const res = await PATCH(fakePatchRequest(), fakeCtx);
      expect(res.status).toBe(200);

      // Check that report.update was called with status: "amended"
      expect(prisma.report.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: "amended",
          }),
        })
      );
    });

    it("creates a version snapshot", async () => {
      setupAuthMocks();
      const report = makeReport({ status: "draft" });
      vi.mocked(prisma.report.findFirst).mockResolvedValue(report as any);
      vi.mocked(prisma.reportVersion.findFirst).mockResolvedValue(null);
      vi.mocked(prisma.$transaction).mockResolvedValue([
        makeReport({ status: "draft" }),
      ]);

      await PATCH(fakePatchRequest(), fakeCtx);

      // reportVersion.create should have been called (as part of the transaction batch)
      expect(prisma.reportVersion.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          reportId: "report-001",
          versionNum: 1,
          changedById: "user-123",
          changeSummary: "Fixed bond type",
        }),
      });
    });

    it("increments version number based on previous versions", async () => {
      setupAuthMocks();
      const report = makeReport({ status: "draft" });
      vi.mocked(prisma.report.findFirst).mockResolvedValue(report as any);
      vi.mocked(prisma.reportVersion.findFirst).mockResolvedValue({
        versionNum: 3,
      } as any);
      vi.mocked(prisma.$transaction).mockResolvedValue([
        makeReport({ status: "draft" }),
      ]);

      await PATCH(fakePatchRequest(), fakeCtx);

      expect(prisma.reportVersion.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          versionNum: 4,
        }),
      });
    });

    it("calls refreshReportSummaries when amending a published report", async () => {
      setupAuthMocks();
      vi.mocked(prisma.report.findFirst).mockResolvedValue(
        makeReport({ status: "published" }) as any
      );
      vi.mocked(prisma.reportVersion.findFirst).mockResolvedValue(null);
      vi.mocked(prisma.$transaction).mockResolvedValue([
        makeReport({ status: "amended" }),
      ]);

      await PATCH(fakePatchRequest(), fakeCtx);

      expect(refreshReportSummaries).toHaveBeenCalledOnce();
    });

    it("does not call refreshReportSummaries when editing a draft", async () => {
      setupAuthMocks();
      vi.mocked(prisma.report.findFirst).mockResolvedValue(
        makeReport({ status: "draft" }) as any
      );
      vi.mocked(prisma.reportVersion.findFirst).mockResolvedValue(null);
      vi.mocked(prisma.$transaction).mockResolvedValue([
        makeReport({ status: "draft" }),
      ]);

      await PATCH(fakePatchRequest(), fakeCtx);

      expect(refreshReportSummaries).not.toHaveBeenCalled();
    });

    it("calls logAudit with version number on success", async () => {
      setupAuthMocks();
      vi.mocked(prisma.report.findFirst).mockResolvedValue(
        makeReport({ status: "draft" }) as any
      );
      vi.mocked(prisma.reportVersion.findFirst).mockResolvedValue({
        versionNum: 2,
      } as any);
      vi.mocked(prisma.$transaction).mockResolvedValue([
        makeReport({ status: "draft" }),
      ]);

      await PATCH(fakePatchRequest(), fakeCtx);

      expect(logAudit).toHaveBeenCalledWith(
        expect.anything(),
        "update_report",
        expect.anything(),
        expect.objectContaining({ reportId: "report-001", version: 3 })
      );
    });

    it("uses default changeSummary when not provided", async () => {
      setupAuthMocks();
      vi.mocked(prisma.report.findFirst).mockResolvedValue(
        makeReport({ status: "draft" }) as any
      );
      vi.mocked(prisma.reportVersion.findFirst).mockResolvedValue(null);
      vi.mocked(prisma.$transaction).mockResolvedValue([
        makeReport({ status: "draft" }),
      ]);

      // Body without changeSummary
      const req = fakePatchRequest({ bondType: "contract_payment" });
      await PATCH(req, fakeCtx);

      expect(prisma.reportVersion.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          changeSummary: "Report updated",
        }),
      });
    });

    it("does not call update when status check fails", async () => {
      setupAuthMocks();
      vi.mocked(prisma.report.findFirst).mockResolvedValue(
        makeReport({ status: "retracted" }) as any
      );

      await PATCH(fakePatchRequest(), fakeCtx);

      expect(prisma.report.update).not.toHaveBeenCalled();
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });
  });

  // ─── State Machine: comprehensive invalid transitions ──

  describe("State machine: invalid transition coverage", () => {
    it("cannot submit a published report", async () => {
      const { POST } = await import(
        "@/app/api/v1/reports/[reportId]/submit/route"
      );
      setupAuthMocks();
      vi.mocked(prisma.report.findFirst).mockResolvedValue(
        makeReport({ status: "published" }) as any
      );

      const res = await POST(fakeRequest(), fakeCtx);
      expect(res.status).toBe(409);
    });

    it("cannot submit an amended report", async () => {
      const { POST } = await import(
        "@/app/api/v1/reports/[reportId]/submit/route"
      );
      setupAuthMocks();
      vi.mocked(prisma.report.findFirst).mockResolvedValue(
        makeReport({ status: "amended" }) as any
      );

      const res = await POST(fakeRequest(), fakeCtx);
      expect(res.status).toBe(409);
    });

    it("cannot approve a draft report", async () => {
      const { POST } = await import(
        "@/app/api/v1/reports/[reportId]/approve/route"
      );
      setupAuthMocks();
      vi.mocked(prisma.report.findFirst).mockResolvedValue(
        makeReport({ status: "draft" }) as any
      );

      const res = await POST(fakeRequest(), fakeCtx);
      expect(res.status).toBe(409);
    });

    it("cannot approve an amended report", async () => {
      const { POST } = await import(
        "@/app/api/v1/reports/[reportId]/approve/route"
      );
      setupAuthMocks();
      vi.mocked(prisma.report.findFirst).mockResolvedValue(
        makeReport({ status: "amended" }) as any
      );

      const res = await POST(fakeRequest(), fakeCtx);
      expect(res.status).toBe(409);
    });

    it("cannot retract a draft report", async () => {
      const { POST } = await import(
        "@/app/api/v1/reports/[reportId]/retract/route"
      );
      setupAuthMocks();
      vi.mocked(prisma.report.findFirst).mockResolvedValue(
        makeReport({ status: "draft" }) as any
      );

      const res = await POST(fakeRequest(), fakeCtx);
      expect(res.status).toBe(409);
    });

    it("cannot retract a pending_approval report", async () => {
      const { POST } = await import(
        "@/app/api/v1/reports/[reportId]/retract/route"
      );
      setupAuthMocks();
      vi.mocked(prisma.report.findFirst).mockResolvedValue(
        makeReport({ status: "pending_approval" }) as any
      );

      const res = await POST(fakeRequest(), fakeCtx);
      expect(res.status).toBe(409);
    });
  });
});
