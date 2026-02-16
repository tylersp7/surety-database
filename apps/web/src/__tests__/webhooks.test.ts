import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest, NextResponse } from "next/server";

// ─── Mocks ──────────────────────────────────────────────

vi.mock("svix", () => ({
  Webhook: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  prisma: {
    user: {
      update: vi.fn(),
      upsert: vi.fn(),
      updateMany: vi.fn(),
    },
    organization: {
      update: vi.fn(),
      updateMany: vi.fn(),
      findFirst: vi.fn(),
    },
    evidenceAttachment: {
      update: vi.fn(),
    },
    auditLog: {
      create: vi.fn(),
    },
  },
}));

vi.mock("@/lib/stripe", () => ({
  getStripe: vi.fn(),
}));

vi.mock("@/lib/logger", () => ({
  createLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

vi.mock("@/lib/api", () => ({
  apiSuccess: vi.fn((data) => NextResponse.json({ data })),
  apiError: vi.fn((code, msg, status) =>
    NextResponse.json({ error: { code, message: msg } }, { status })
  ),
}));

import { Webhook } from "svix";
import { prisma } from "@/lib/db";
import { getStripe } from "@/lib/stripe";

// ─── Helpers ────────────────────────────────────────────

function makeRequest(
  url: string,
  body: string,
  headers: Record<string, string> = {}
): NextRequest {
  return new NextRequest(url, {
    method: "POST",
    body,
    headers,
  });
}

// ─── Clerk Webhook Tests ────────────────────────────────

describe("Clerk Webhook", () => {
  const originalEnv = process.env.CLERK_WEBHOOK_SECRET;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules(); // Force module reload to pick up env changes
    process.env.CLERK_WEBHOOK_SECRET = "test-secret";
  });

  afterEach(() => {
    if (originalEnv !== undefined) {
      process.env.CLERK_WEBHOOK_SECRET = originalEnv;
    } else {
      delete process.env.CLERK_WEBHOOK_SECRET;
    }
  });

  it("returns 500 when CLERK_WEBHOOK_SECRET not configured", async () => {
    delete process.env.CLERK_WEBHOOK_SECRET;
    vi.resetModules(); // Reload module after changing env
    const module = await import("@/app/api/v1/webhooks/clerk/route");

    const req = makeRequest("http://localhost/api/v1/webhooks/clerk", "{}");
    const res = await module.POST(req);

    expect(res.status).toBe(500);
    const json = await res.json();
    expect(json.error).toBe("Webhook not configured");
  });

  it("returns 400 when svix headers are missing", async () => {
    const module = await import("@/app/api/v1/webhooks/clerk/route");

    const req = makeRequest("http://localhost/api/v1/webhooks/clerk", "{}");
    const res = await module.POST(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toBe("Missing svix headers");
  });

  it("returns 401 when signature verification fails", async () => {
    const mockVerify = vi.fn().mockImplementation(() => {
      throw new Error("Invalid signature");
    });
    vi.mocked(Webhook).mockImplementation(function(this: any) {
      this.verify = mockVerify;
      return this;
    } as any);

    const module = await import("@/app/api/v1/webhooks/clerk/route");

    const req = makeRequest(
      "http://localhost/api/v1/webhooks/clerk",
      JSON.stringify({ type: "user.created" }),
      {
        "svix-id": "msg_123",
        "svix-timestamp": "1234567890",
        "svix-signature": "v1,bad-sig",
      }
    );

    const res = await module.POST(req);
    expect(res.status).toBe(401);
    const json = await res.json();
    expect(json.error).toBe("Invalid signature");
  });

  it("activates invited user on user.created with pendingUserId", async () => {
    const event = {
      type: "user.created",
      data: {
        id: "clerk_user_123",
        email_addresses: [{ email_address: "invited@example.com" }],
        first_name: "Invited",
        last_name: "User",
        public_metadata: {
          userId: "pending-user-id",
          orgId: "org-123",
          role: "reporter",
        },
      },
    };

    const mockVerify = vi.fn().mockReturnValue(event);
    vi.mocked(Webhook).mockImplementation(function(this: any) {
      this.verify = mockVerify;
      return this;
    } as any);

    vi.mocked(prisma.user.update).mockResolvedValue({} as any);

    const module = await import("@/app/api/v1/webhooks/clerk/route");

    const req = makeRequest(
      "http://localhost/api/v1/webhooks/clerk",
      JSON.stringify(event),
      {
        "svix-id": "msg_123",
        "svix-timestamp": "1234567890",
        "svix-signature": "v1,valid-sig",
      }
    );

    const res = await module.POST(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.received).toBe(true);

    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: "pending-user-id" },
      data: {
        authSubject: "clerk_user_123",
        email: "invited@example.com",
        fullName: "Invited User",
        isActive: true,
      },
    });
  });

  it("upserts new user on user.created without pendingUserId but with orgId", async () => {
    const event = {
      type: "user.created",
      data: {
        id: "clerk_user_456",
        email_addresses: [{ email_address: "newuser@example.com" }],
        first_name: "New",
        last_name: "User",
        public_metadata: {
          orgId: "org-456",
          role: "compliance",
        },
      },
    };

    const mockVerify = vi.fn().mockReturnValue(event);
    vi.mocked(Webhook).mockImplementation(function(this: any) {
      this.verify = mockVerify;
      return this;
    } as any);

    vi.mocked(prisma.user.upsert).mockResolvedValue({} as any);

    const module = await import("@/app/api/v1/webhooks/clerk/route");

    const req = makeRequest(
      "http://localhost/api/v1/webhooks/clerk",
      JSON.stringify(event),
      {
        "svix-id": "msg_123",
        "svix-timestamp": "1234567890",
        "svix-signature": "v1,valid-sig",
      }
    );

    const res = await module.POST(req);
    expect(res.status).toBe(200);

    expect(prisma.user.upsert).toHaveBeenCalledWith({
      where: { authSubject: "clerk_user_456" },
      create: {
        authSubject: "clerk_user_456",
        orgId: "org-456",
        email: "newuser@example.com",
        fullName: "New User",
        role: "compliance",
        isActive: true,
      },
      update: {
        email: "newuser@example.com",
        fullName: "New User",
      },
    });
  });

  it("skips user.created when no orgId in metadata", async () => {
    const event = {
      type: "user.created",
      data: {
        id: "clerk_user_789",
        email_addresses: [{ email_address: "noorg@example.com" }],
        first_name: "No",
        last_name: "Org",
        public_metadata: {},
      },
    };

    const mockVerify = vi.fn().mockReturnValue(event);
    vi.mocked(Webhook).mockImplementation(function(this: any) {
      this.verify = mockVerify;
      return this;
    } as any);

    const module = await import("@/app/api/v1/webhooks/clerk/route");

    const req = makeRequest(
      "http://localhost/api/v1/webhooks/clerk",
      JSON.stringify(event),
      {
        "svix-id": "msg_123",
        "svix-timestamp": "1234567890",
        "svix-signature": "v1,valid-sig",
      }
    );

    const res = await module.POST(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.received).toBe(true);

    expect(prisma.user.update).not.toHaveBeenCalled();
    expect(prisma.user.upsert).not.toHaveBeenCalled();
  });

  it("syncs email and name on user.updated", async () => {
    const event = {
      type: "user.updated",
      data: {
        id: "clerk_user_999",
        email_addresses: [{ email_address: "updated@example.com" }],
        first_name: "Updated",
        last_name: "Name",
      },
    };

    const mockVerify = vi.fn().mockReturnValue(event);
    vi.mocked(Webhook).mockImplementation(function(this: any) {
      this.verify = mockVerify;
      return this;
    } as any);

    vi.mocked(prisma.user.updateMany).mockResolvedValue({ count: 1 } as any);

    const module = await import("@/app/api/v1/webhooks/clerk/route");

    const req = makeRequest(
      "http://localhost/api/v1/webhooks/clerk",
      JSON.stringify(event),
      {
        "svix-id": "msg_123",
        "svix-timestamp": "1234567890",
        "svix-signature": "v1,valid-sig",
      }
    );

    const res = await module.POST(req);
    expect(res.status).toBe(200);

    expect(prisma.user.updateMany).toHaveBeenCalledWith({
      where: { authSubject: "clerk_user_999" },
      data: {
        email: "updated@example.com",
        fullName: "Updated Name",
      },
    });
  });

  it("soft deletes user on user.deleted", async () => {
    const event = {
      type: "user.deleted",
      data: {
        id: "clerk_user_deleted",
      },
    };

    const mockVerify = vi.fn().mockReturnValue(event);
    vi.mocked(Webhook).mockImplementation(function(this: any) {
      this.verify = mockVerify;
      return this;
    } as any);

    vi.mocked(prisma.user.updateMany).mockResolvedValue({ count: 1 } as any);

    const module = await import("@/app/api/v1/webhooks/clerk/route");

    const req = makeRequest(
      "http://localhost/api/v1/webhooks/clerk",
      JSON.stringify(event),
      {
        "svix-id": "msg_123",
        "svix-timestamp": "1234567890",
        "svix-signature": "v1,valid-sig",
      }
    );

    const res = await module.POST(req);
    expect(res.status).toBe(200);

    expect(prisma.user.updateMany).toHaveBeenCalledWith({
      where: { authSubject: "clerk_user_deleted" },
      data: { isActive: false },
    });
  });

  it("returns received: true for unknown event types", async () => {
    const event = {
      type: "organization.created",
      data: {
        id: "org_123",
      },
    };

    const mockVerify = vi.fn().mockReturnValue(event);
    vi.mocked(Webhook).mockImplementation(function(this: any) {
      this.verify = mockVerify;
      return this;
    } as any);

    const module = await import("@/app/api/v1/webhooks/clerk/route");

    const req = makeRequest(
      "http://localhost/api/v1/webhooks/clerk",
      JSON.stringify(event),
      {
        "svix-id": "msg_123",
        "svix-timestamp": "1234567890",
        "svix-signature": "v1,valid-sig",
      }
    );

    const res = await module.POST(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.received).toBe(true);

    expect(prisma.user.update).not.toHaveBeenCalled();
    expect(prisma.user.upsert).not.toHaveBeenCalled();
    expect(prisma.user.updateMany).not.toHaveBeenCalled();
  });
});

// ─── Stripe Webhook Tests ───────────────────────────────

describe("Stripe Webhook", () => {
  let POST: (req: NextRequest) => Promise<Response>;

  beforeEach(async () => {
    vi.clearAllMocks();
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_test";

    const mockConstructEvent = vi.fn();
    const mockRetrieve = vi.fn();
    vi.mocked(getStripe).mockReturnValue({
      webhooks: { constructEvent: mockConstructEvent },
      subscriptions: { retrieve: mockRetrieve },
    } as any);

    const module = await import("@/app/api/v1/webhooks/stripe/route");
    POST = module.POST;
  });

  afterEach(() => {
    delete process.env.STRIPE_WEBHOOK_SECRET;
  });

  it("returns 400 when signature header is missing", async () => {
    const req = makeRequest(
      "http://localhost/api/v1/webhooks/stripe",
      JSON.stringify({})
    );

    const res = await POST(req);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error.code).toBe("INVALID_SIGNATURE");
  });

  it("returns 400 when signature verification fails", async () => {
    const mockConstructEvent = vi.fn().mockImplementation(() => {
      throw new Error("Invalid signature");
    });
    vi.mocked(getStripe).mockReturnValue({
      webhooks: { constructEvent: mockConstructEvent },
    } as any);

    const req = makeRequest(
      "http://localhost/api/v1/webhooks/stripe",
      JSON.stringify({}),
      { "stripe-signature": "t=123,v1=bad" }
    );

    const res = await POST(req);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error.code).toBe("INVALID_SIGNATURE");
  });

  it("updates org on checkout.session.completed", async () => {
    const subscription = {
      id: "sub_123",
      metadata: { orgId: "org-456", plan: "professional" },
      status: "active",
      trial_end: null,
    };

    const event = {
      type: "checkout.session.completed",
      data: {
        object: {
          subscription: "sub_123",
          metadata: { orgId: "org-456" },
        },
      },
    };

    const mockConstructEvent = vi.fn().mockReturnValue(event);
    const mockRetrieve = vi.fn().mockResolvedValue(subscription);
    vi.mocked(getStripe).mockReturnValue({
      webhooks: { constructEvent: mockConstructEvent },
      subscriptions: { retrieve: mockRetrieve },
    } as any);

    vi.mocked(prisma.organization.update).mockResolvedValue({} as any);

    const req = makeRequest(
      "http://localhost/api/v1/webhooks/stripe",
      JSON.stringify(event),
      { "stripe-signature": "t=123,v1=valid" }
    );

    const res = await POST(req);
    expect(res.status).toBe(200);

    expect(mockRetrieve).toHaveBeenCalledWith("sub_123");
    expect(prisma.organization.update).toHaveBeenCalledWith({
      where: { id: "org-456" },
      data: {
        stripeSubscriptionId: "sub_123",
        subscriptionStatus: "active",
        subscriptionPlan: "professional",
        trialEndsAt: null,
        onboardingStep: "active",
      },
    });
  });

  it("updates org on customer.subscription.updated", async () => {
    const event = {
      type: "customer.subscription.updated",
      data: {
        object: {
          id: "sub_789",
          metadata: { orgId: "org-789", plan: "enterprise" },
          status: "active",
          trial_end: 1672531200, // Unix timestamp
        },
      },
    };

    const mockConstructEvent = vi.fn().mockReturnValue(event);
    vi.mocked(getStripe).mockReturnValue({
      webhooks: { constructEvent: mockConstructEvent },
    } as any);

    vi.mocked(prisma.organization.update).mockResolvedValue({} as any);

    const req = makeRequest(
      "http://localhost/api/v1/webhooks/stripe",
      JSON.stringify(event),
      { "stripe-signature": "t=123,v1=valid" }
    );

    const res = await POST(req);
    expect(res.status).toBe(200);

    expect(prisma.organization.update).toHaveBeenCalledWith({
      where: { id: "org-789" },
      data: {
        subscriptionStatus: "active",
        subscriptionPlan: "enterprise",
        trialEndsAt: new Date(1672531200 * 1000),
      },
    });
  });

  it("cancels org subscription on customer.subscription.deleted", async () => {
    const event = {
      type: "customer.subscription.deleted",
      data: {
        object: {
          id: "sub_canceled",
          metadata: { orgId: "org-canceled" },
        },
      },
    };

    const mockConstructEvent = vi.fn().mockReturnValue(event);
    vi.mocked(getStripe).mockReturnValue({
      webhooks: { constructEvent: mockConstructEvent },
    } as any);

    vi.mocked(prisma.organization.update).mockResolvedValue({} as any);

    const req = makeRequest(
      "http://localhost/api/v1/webhooks/stripe",
      JSON.stringify(event),
      { "stripe-signature": "t=123,v1=valid" }
    );

    const res = await POST(req);
    expect(res.status).toBe(200);

    expect(prisma.organization.update).toHaveBeenCalledWith({
      where: { id: "org-canceled" },
      data: {
        subscriptionStatus: "canceled",
        stripeSubscriptionId: null,
      },
    });
  });

  it("sets past_due and creates audit log on invoice.payment_failed", async () => {
    const event = {
      type: "invoice.payment_failed",
      data: {
        object: {
          id: "inv_failed",
          customer: "cus_123",
          amount_due: 5000,
          currency: "usd",
          attempt_count: 2,
        },
      },
    };

    const mockConstructEvent = vi.fn().mockReturnValue(event);
    vi.mocked(getStripe).mockReturnValue({
      webhooks: { constructEvent: mockConstructEvent },
    } as any);

    vi.mocked(prisma.organization.findFirst).mockResolvedValue({
      id: "org-payment-failed",
    } as any);
    vi.mocked(prisma.organization.updateMany).mockResolvedValue({
      count: 1,
    } as any);
    vi.mocked(prisma.auditLog.create).mockResolvedValue({} as any);

    const req = makeRequest(
      "http://localhost/api/v1/webhooks/stripe",
      JSON.stringify(event),
      { "stripe-signature": "t=123,v1=valid" }
    );

    const res = await POST(req);
    expect(res.status).toBe(200);

    expect(prisma.organization.updateMany).toHaveBeenCalledWith({
      where: { stripeCustomerId: "cus_123" },
      data: { subscriptionStatus: "past_due" },
    });

    expect(prisma.auditLog.create).toHaveBeenCalledWith({
      data: {
        orgId: "org-payment-failed",
        action: "payment_failed",
        metadata: {
          invoiceId: "inv_failed",
          amountDue: 5000,
          currency: "usd",
          attemptCount: 2,
        },
      },
    });
  });
});

// ─── Stripe mapStatus Tests ─────────────────────────────

describe("Stripe mapStatus helper", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_test";
  });

  // We'll test this indirectly through subscription updates
  it("maps trialing status correctly", async () => {
    const event = {
      type: "customer.subscription.updated",
      data: {
        object: {
          metadata: { orgId: "org-123" },
          status: "trialing",
          trial_end: null,
        },
      },
    };

    const mockConstructEvent = vi.fn().mockReturnValue(event);
    vi.mocked(getStripe).mockReturnValue({
      webhooks: { constructEvent: mockConstructEvent },
    } as any);

    vi.mocked(prisma.organization.update).mockResolvedValue({} as any);

    const module = await import("@/app/api/v1/webhooks/stripe/route");
    const req = makeRequest(
      "http://localhost/api/v1/webhooks/stripe",
      JSON.stringify(event),
      { "stripe-signature": "t=123,v1=valid" }
    );

    await module.POST(req);

    expect(prisma.organization.update).toHaveBeenCalled();
    const updateCall = vi.mocked(prisma.organization.update).mock.calls[0][0];
    expect(updateCall.data.subscriptionStatus).toBe("trialing");
  });

  it("maps past_due status correctly", async () => {
    const event = {
      type: "customer.subscription.updated",
      data: {
        object: {
          metadata: { orgId: "org-123" },
          status: "past_due",
          trial_end: null,
        },
      },
    };

    const mockConstructEvent = vi.fn().mockReturnValue(event);
    vi.mocked(getStripe).mockReturnValue({
      webhooks: { constructEvent: mockConstructEvent },
    } as any);

    vi.mocked(prisma.organization.update).mockResolvedValue({} as any);

    const module = await import("@/app/api/v1/webhooks/stripe/route");
    const req = makeRequest(
      "http://localhost/api/v1/webhooks/stripe",
      JSON.stringify(event),
      { "stripe-signature": "t=123,v1=valid" }
    );

    await module.POST(req);

    expect(prisma.organization.update).toHaveBeenCalled();
    const updateCall = vi.mocked(prisma.organization.update).mock.calls[0][0];
    expect(updateCall.data.subscriptionStatus).toBe("past_due");
  });

  it("maps incomplete_expired to canceled", async () => {
    const event = {
      type: "customer.subscription.updated",
      data: {
        object: {
          metadata: { orgId: "org-123" },
          status: "incomplete_expired",
          trial_end: null,
        },
      },
    };

    const mockConstructEvent = vi.fn().mockReturnValue(event);
    vi.mocked(getStripe).mockReturnValue({
      webhooks: { constructEvent: mockConstructEvent },
    } as any);

    vi.mocked(prisma.organization.update).mockResolvedValue({} as any);

    const module = await import("@/app/api/v1/webhooks/stripe/route");
    const req = makeRequest(
      "http://localhost/api/v1/webhooks/stripe",
      JSON.stringify(event),
      { "stripe-signature": "t=123,v1=valid" }
    );

    await module.POST(req);

    expect(prisma.organization.update).toHaveBeenCalled();
    const updateCall = vi.mocked(prisma.organization.update).mock.calls[0][0];
    expect(updateCall.data.subscriptionStatus).toBe("canceled");
  });

  it("maps incomplete to unpaid", async () => {
    const event = {
      type: "customer.subscription.updated",
      data: {
        object: {
          metadata: { orgId: "org-123" },
          status: "incomplete",
          trial_end: null,
        },
      },
    };

    const mockConstructEvent = vi.fn().mockReturnValue(event);
    vi.mocked(getStripe).mockReturnValue({
      webhooks: { constructEvent: mockConstructEvent },
    } as any);

    vi.mocked(prisma.organization.update).mockResolvedValue({} as any);

    const module = await import("@/app/api/v1/webhooks/stripe/route");
    const req = makeRequest(
      "http://localhost/api/v1/webhooks/stripe",
      JSON.stringify(event),
      { "stripe-signature": "t=123,v1=valid" }
    );

    await module.POST(req);

    expect(prisma.organization.update).toHaveBeenCalled();
    const updateCall = vi.mocked(prisma.organization.update).mock.calls[0][0];
    expect(updateCall.data.subscriptionStatus).toBe("unpaid");
  });

  it("maps unknown status to canceled", async () => {
    const event = {
      type: "customer.subscription.updated",
      data: {
        object: {
          metadata: { orgId: "org-123" },
          status: "unknown_status",
          trial_end: null,
        },
      },
    };

    const mockConstructEvent = vi.fn().mockReturnValue(event);
    vi.mocked(getStripe).mockReturnValue({
      webhooks: { constructEvent: mockConstructEvent },
    } as any);

    vi.mocked(prisma.organization.update).mockResolvedValue({} as any);

    const module = await import("@/app/api/v1/webhooks/stripe/route");
    const req = makeRequest(
      "http://localhost/api/v1/webhooks/stripe",
      JSON.stringify(event),
      { "stripe-signature": "t=123,v1=valid" }
    );

    await module.POST(req);

    expect(prisma.organization.update).toHaveBeenCalled();
    const updateCall = vi.mocked(prisma.organization.update).mock.calls[0][0];
    expect(updateCall.data.subscriptionStatus).toBe("canceled");
  });
});

// ─── Scan-Result Webhook Tests ──────────────────────────

describe("Scan-Result Webhook", () => {
  let POST: (req: NextRequest) => Promise<Response>;

  beforeEach(async () => {
    vi.clearAllMocks();
    process.env.N8N_WEBHOOK_SECRET = "scan-secret";

    const module = await import("@/app/api/v1/webhooks/scan-result/route");
    POST = module.POST;
  });

  afterEach(() => {
    delete process.env.N8N_WEBHOOK_SECRET;
  });

  it("returns 401 when secret is missing", async () => {
    delete process.env.N8N_WEBHOOK_SECRET;
    const module = await import("@/app/api/v1/webhooks/scan-result/route");
    POST = module.POST;

    const req = makeRequest(
      "http://localhost/api/v1/webhooks/scan-result",
      JSON.stringify({
        evidenceId: "550e8400-e29b-41d4-a716-446655440000",
        status: "clean",
      })
    );

    const res = await POST(req);
    expect(res.status).toBe(401);
    const json = await res.json();
    expect(json.error.code).toBe("UNAUTHORIZED");
  });

  it("returns 401 when secret is wrong", async () => {
    const req = makeRequest(
      "http://localhost/api/v1/webhooks/scan-result",
      JSON.stringify({
        evidenceId: "550e8400-e29b-41d4-a716-446655440000",
        status: "clean",
      }),
      { authorization: "Bearer wrong-secret" }
    );

    const res = await POST(req);
    expect(res.status).toBe(401);
    const json = await res.json();
    expect(json.error.code).toBe("UNAUTHORIZED");
  });

  it("returns 400 when body validation fails", async () => {
    const req = makeRequest(
      "http://localhost/api/v1/webhooks/scan-result",
      JSON.stringify({ evidenceId: "not-a-uuid", status: "invalid" }),
      { authorization: "Bearer scan-secret" }
    );

    const res = await POST(req);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error.code).toBe("VALIDATION_ERROR");
  });

  it("updates evidence to clean status", async () => {
    const evidenceId = "550e8400-e29b-41d4-a716-446655440000";
    vi.mocked(prisma.evidenceAttachment.update).mockResolvedValue({
      id: evidenceId,
      scanStatus: "clean",
    } as any);

    const req = makeRequest(
      "http://localhost/api/v1/webhooks/scan-result",
      JSON.stringify({ evidenceId, status: "clean" }),
      { authorization: "Bearer scan-secret" }
    );

    const res = await POST(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.evidenceId).toBe(evidenceId);
    expect(json.data.scanStatus).toBe("clean");

    expect(prisma.evidenceAttachment.update).toHaveBeenCalledWith({
      where: { id: evidenceId },
      data: { scanStatus: "clean" },
    });
  });

  it("updates evidence to quarantined status and logs warning", async () => {
    const evidenceId = "660e8400-e29b-41d4-a716-446655440001";
    vi.mocked(prisma.evidenceAttachment.update).mockResolvedValue({
      id: evidenceId,
      scanStatus: "quarantined",
    } as any);

    const req = makeRequest(
      "http://localhost/api/v1/webhooks/scan-result",
      JSON.stringify({
        evidenceId,
        status: "quarantined",
        details: "Malware detected",
      }),
      { authorization: "Bearer scan-secret" }
    );

    const res = await POST(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.scanStatus).toBe("quarantined");

    expect(prisma.evidenceAttachment.update).toHaveBeenCalledWith({
      where: { id: evidenceId },
      data: { scanStatus: "quarantined" },
    });
  });

  it("returns 500 on database error", async () => {
    vi.mocked(prisma.evidenceAttachment.update).mockRejectedValue(
      new Error("Database connection failed")
    );

    const req = makeRequest(
      "http://localhost/api/v1/webhooks/scan-result",
      JSON.stringify({
        evidenceId: "770e8400-e29b-41d4-a716-446655440002",
        status: "clean",
      }),
      { authorization: "Bearer scan-secret" }
    );

    const res = await POST(req);
    expect(res.status).toBe(500);
    const json = await res.json();
    expect(json.error.code).toBe("INTERNAL_ERROR");
  });
});
