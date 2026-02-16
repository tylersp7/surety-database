import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import { NextRequest } from "next/server";
import { z } from "zod";

// ─── Mocks ──────────────────────────────────────────────

vi.mock("@/lib/auth", () => ({
  resolveUser: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  prisma: {
    organization: {
      findUnique: vi.fn(),
    },
  },
}));

import {
  apiSuccess,
  apiError,
  withAuth,
  withVerifiedOrg,
  withRoles,
  withActiveSubscription,
  withPlatformAdmin,
  isPlatformAdmin,
  parseQuery,
} from "@/lib/api";
import { resolveUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import type { RequestUser } from "@surety/shared";

// ─── Helpers ────────────────────────────────────────────

function fakeRequest(url = "http://localhost/api/test"): NextRequest {
  return new NextRequest(new URL(url));
}

const fakeCtx = { params: Promise.resolve({}) };

function makeUser(overrides: Partial<RequestUser> = {}): RequestUser {
  return {
    userId: "user-123",
    orgId: "org-456",
    orgVerified: true,
    role: "reporter",
    ...overrides,
  };
}

// ─── Tests ──────────────────────────────────────────────

describe("apiSuccess", () => {
  it("returns 200 with { data: T } by default", async () => {
    const res = apiSuccess({ name: "Acme" });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ data: { name: "Acme" } });
  });

  it("accepts a custom status code", async () => {
    const res = apiSuccess({ id: "new-1" }, 201);
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body).toEqual({ data: { id: "new-1" } });
  });
});

describe("apiError", () => {
  it("returns the correct status, code, and message", async () => {
    const res = apiError("NOT_FOUND", "Report not found", 404);
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body).toEqual({
      error: { code: "NOT_FOUND", message: "Report not found" },
    });
  });

  it("includes details when provided", async () => {
    const res = apiError("VALIDATION", "Invalid input", 400, {
      field: "email",
    });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.details).toEqual({ field: "email" });
  });
});

describe("withAuth", () => {
  beforeEach(() => {
    vi.mocked(resolveUser).mockReset();
  });

  it("returns 401 when resolveUser returns null", async () => {
    vi.mocked(resolveUser).mockResolvedValue(null);

    const handler = vi.fn();
    const guarded = withAuth(handler);

    const res = await guarded(fakeRequest(), fakeCtx);
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error.code).toBe("UNAUTHORIZED");
    expect(handler).not.toHaveBeenCalled();
  });

  it("passes user to handler when authenticated", async () => {
    const user = makeUser();
    vi.mocked(resolveUser).mockResolvedValue(user);

    const handler = vi.fn().mockResolvedValue(apiSuccess({ ok: true }));
    const guarded = withAuth(handler);

    const req = fakeRequest();
    const res = await guarded(req, fakeCtx);

    expect(res.status).toBe(200);
    expect(handler).toHaveBeenCalledOnce();
    expect(handler.mock.calls[0][1].user).toEqual(user);
  });

  it("handler receives the correct user object shape", async () => {
    const user = makeUser({
      userId: "u-abc",
      orgId: "o-xyz",
      orgVerified: false,
      role: "compliance",
    });
    vi.mocked(resolveUser).mockResolvedValue(user);

    const handler = vi.fn().mockResolvedValue(apiSuccess({}));
    const guarded = withAuth(handler);
    await guarded(fakeRequest(), fakeCtx);

    const passedUser = handler.mock.calls[0][1].user;
    expect(passedUser.userId).toBe("u-abc");
    expect(passedUser.orgId).toBe("o-xyz");
    expect(passedUser.orgVerified).toBe(false);
    expect(passedUser.role).toBe("compliance");
  });
});

describe("withVerifiedOrg", () => {
  it("returns 403 when orgVerified is false", async () => {
    const user = makeUser({ orgVerified: false });
    const handler = vi.fn();
    const guarded = withVerifiedOrg(handler);

    const res = await guarded(fakeRequest(), { ...fakeCtx, user });
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error.code).toBe("ORG_NOT_VERIFIED");
    expect(handler).not.toHaveBeenCalled();
  });

  it("passes through when orgVerified is true", async () => {
    const user = makeUser({ orgVerified: true });
    const handler = vi.fn().mockResolvedValue(apiSuccess({ ok: true }));
    const guarded = withVerifiedOrg(handler);

    const res = await guarded(fakeRequest(), { ...fakeCtx, user });
    expect(res.status).toBe(200);
    expect(handler).toHaveBeenCalledOnce();
  });
});

describe("withRoles", () => {
  it("returns 403 when role does not match", async () => {
    const user = makeUser({ role: "reporter" });
    const handler = vi.fn();
    const guarded = withRoles("org_admin")(handler);

    const res = await guarded(fakeRequest(), { ...fakeCtx, user });
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error.code).toBe("FORBIDDEN");
    expect(handler).not.toHaveBeenCalled();
  });

  it("passes through when role matches", async () => {
    const user = makeUser({ role: "org_admin" });
    const handler = vi.fn().mockResolvedValue(apiSuccess({ ok: true }));
    const guarded = withRoles("org_admin")(handler);

    const res = await guarded(fakeRequest(), { ...fakeCtx, user });
    expect(res.status).toBe(200);
    expect(handler).toHaveBeenCalledOnce();
  });

  it("accepts multiple roles and passes when any match", async () => {
    const user = makeUser({ role: "compliance" });
    const handler = vi.fn().mockResolvedValue(apiSuccess({ ok: true }));
    const guarded = withRoles("org_admin", "compliance")(handler);

    const res = await guarded(fakeRequest(), { ...fakeCtx, user });
    expect(res.status).toBe(200);
    expect(handler).toHaveBeenCalledOnce();
  });
});

describe("withActiveSubscription", () => {
  beforeEach(() => {
    vi.mocked(prisma.organization.findUnique).mockReset();
  });

  it("returns 402 when subscription status is canceled", async () => {
    vi.mocked(prisma.organization.findUnique).mockResolvedValue({
      subscriptionStatus: "canceled",
      trialEndsAt: null,
    } as any);

    const user = makeUser();
    const handler = vi.fn();
    const guarded = withActiveSubscription(handler);

    const res = await guarded(fakeRequest(), { ...fakeCtx, user });
    expect(res.status).toBe(402);
    const body = await res.json();
    expect(body.error.code).toBe("SUBSCRIPTION_REQUIRED");
    expect(handler).not.toHaveBeenCalled();
  });

  it("returns 402 when org is not found", async () => {
    vi.mocked(prisma.organization.findUnique).mockResolvedValue(null);

    const user = makeUser();
    const handler = vi.fn();
    const guarded = withActiveSubscription(handler);

    const res = await guarded(fakeRequest(), { ...fakeCtx, user });
    expect(res.status).toBe(402);
    expect(handler).not.toHaveBeenCalled();
  });

  it("passes through when status is active", async () => {
    vi.mocked(prisma.organization.findUnique).mockResolvedValue({
      subscriptionStatus: "active",
      trialEndsAt: null,
    } as any);

    const user = makeUser();
    const handler = vi.fn().mockResolvedValue(apiSuccess({ ok: true }));
    const guarded = withActiveSubscription(handler);

    const res = await guarded(fakeRequest(), { ...fakeCtx, user });
    expect(res.status).toBe(200);
    expect(handler).toHaveBeenCalledOnce();
  });

  it("passes through when status is trialing", async () => {
    vi.mocked(prisma.organization.findUnique).mockResolvedValue({
      subscriptionStatus: "trialing",
      trialEndsAt: new Date(),
    } as any);

    const user = makeUser();
    const handler = vi.fn().mockResolvedValue(apiSuccess({ ok: true }));
    const guarded = withActiveSubscription(handler);

    const res = await guarded(fakeRequest(), { ...fakeCtx, user });
    expect(res.status).toBe(200);
    expect(handler).toHaveBeenCalledOnce();
  });

  it("queries the org by the user's orgId", async () => {
    vi.mocked(prisma.organization.findUnique).mockResolvedValue({
      subscriptionStatus: "active",
      trialEndsAt: null,
    } as any);

    const user = makeUser({ orgId: "org-specific-id" });
    const handler = vi.fn().mockResolvedValue(apiSuccess({}));
    const guarded = withActiveSubscription(handler);

    await guarded(fakeRequest(), { ...fakeCtx, user });

    expect(prisma.organization.findUnique).toHaveBeenCalledWith({
      where: { id: "org-specific-id" },
      select: { subscriptionStatus: true, trialEndsAt: true },
    });
  });
});

describe("isPlatformAdmin", () => {
  const originalEnv = process.env.PLATFORM_ADMIN_IDS;

  beforeEach(() => {
    delete process.env.PLATFORM_ADMIN_IDS;
  });

  afterAll(() => {
    if (originalEnv !== undefined) {
      process.env.PLATFORM_ADMIN_IDS = originalEnv;
    } else {
      delete process.env.PLATFORM_ADMIN_IDS;
    }
  });

  it("returns true when user ID is in PLATFORM_ADMIN_IDS", () => {
    process.env.PLATFORM_ADMIN_IDS = "user-aaa,user-123,user-zzz";
    const user = makeUser({ userId: "user-123" });
    expect(isPlatformAdmin(user)).toBe(true);
  });

  it("returns false when user ID is not in PLATFORM_ADMIN_IDS", () => {
    process.env.PLATFORM_ADMIN_IDS = "user-aaa,user-bbb";
    const user = makeUser({ userId: "user-123" });
    expect(isPlatformAdmin(user)).toBe(false);
  });

  it("falls back to org_admin role when PLATFORM_ADMIN_IDS is unset", () => {
    // No PLATFORM_ADMIN_IDS set
    const admin = makeUser({ role: "org_admin" });
    expect(isPlatformAdmin(admin)).toBe(true);

    const reporter = makeUser({ role: "reporter" });
    expect(isPlatformAdmin(reporter)).toBe(false);
  });

  it("falls back to org_admin role when PLATFORM_ADMIN_IDS is empty", () => {
    process.env.PLATFORM_ADMIN_IDS = "";
    const admin = makeUser({ role: "org_admin" });
    expect(isPlatformAdmin(admin)).toBe(true);
  });
});

describe("withPlatformAdmin", () => {
  const originalEnv = process.env.PLATFORM_ADMIN_IDS;

  beforeEach(() => {
    delete process.env.PLATFORM_ADMIN_IDS;
  });

  afterAll(() => {
    if (originalEnv !== undefined) {
      process.env.PLATFORM_ADMIN_IDS = originalEnv;
    } else {
      delete process.env.PLATFORM_ADMIN_IDS;
    }
  });

  it("returns 403 when user is not a platform admin", async () => {
    process.env.PLATFORM_ADMIN_IDS = "user-aaa";
    const user = makeUser({ userId: "user-not-admin" });
    const handler = vi.fn();
    const guarded = withPlatformAdmin(handler);

    const res = await guarded(fakeRequest(), { ...fakeCtx, user });
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error.code).toBe("FORBIDDEN");
    expect(handler).not.toHaveBeenCalled();
  });

  it("passes through when user is a platform admin", async () => {
    process.env.PLATFORM_ADMIN_IDS = "user-123";
    const user = makeUser({ userId: "user-123" });
    const handler = vi.fn().mockResolvedValue(apiSuccess({ admin: true }));
    const guarded = withPlatformAdmin(handler);

    const res = await guarded(fakeRequest(), { ...fakeCtx, user });
    expect(res.status).toBe(200);
    expect(handler).toHaveBeenCalledOnce();
  });
});

describe("parseQuery", () => {
  it("parses URL search params through a Zod schema", () => {
    const schema = z.object({
      q: z.string(),
      limit: z.string().optional(),
    });

    const req = fakeRequest("http://localhost/api/test?q=acme&limit=10");
    const result = parseQuery(req, schema);

    expect(result).toEqual({ q: "acme", limit: "10" });
  });

  it("throws ZodError when params fail validation", () => {
    const schema = z.object({
      q: z.string().min(1),
    });

    const req = fakeRequest("http://localhost/api/test");
    expect(() => parseQuery(req, schema)).toThrow();
  });

  it("ignores extra params not in the schema (with strict off)", () => {
    const schema = z.object({
      q: z.string(),
    });

    const req = fakeRequest("http://localhost/api/test?q=acme&extra=yes");
    const result = parseQuery(req, schema);
    expect(result).toEqual({ q: "acme" });
  });
});

describe("guard composition", () => {
  beforeEach(() => {
    vi.mocked(resolveUser).mockReset();
    vi.mocked(prisma.organization.findUnique).mockReset();
  });

  it("withAuth -> withVerifiedOrg chain works end-to-end", async () => {
    const user = makeUser({ orgVerified: true });
    vi.mocked(resolveUser).mockResolvedValue(user);

    const innerHandler = vi.fn().mockResolvedValue(apiSuccess({ ok: true }));
    const guarded = withAuth(withVerifiedOrg(innerHandler));

    const res = await guarded(fakeRequest(), fakeCtx);
    expect(res.status).toBe(200);
    expect(innerHandler).toHaveBeenCalledOnce();
  });

  it("withAuth -> withVerifiedOrg stops at unverified org", async () => {
    const user = makeUser({ orgVerified: false });
    vi.mocked(resolveUser).mockResolvedValue(user);

    const innerHandler = vi.fn();
    const guarded = withAuth(withVerifiedOrg(innerHandler));

    const res = await guarded(fakeRequest(), fakeCtx);
    expect(res.status).toBe(403);
    expect(innerHandler).not.toHaveBeenCalled();
  });

  it("withAuth -> withRoles -> handler composition", async () => {
    const user = makeUser({ role: "compliance" });
    vi.mocked(resolveUser).mockResolvedValue(user);

    const innerHandler = vi.fn().mockResolvedValue(apiSuccess({ ok: true }));
    const guarded = withAuth(withRoles("org_admin", "compliance")(innerHandler));

    const res = await guarded(fakeRequest(), fakeCtx);
    expect(res.status).toBe(200);
    expect(innerHandler).toHaveBeenCalledOnce();
  });

  it("full chain: withAuth -> withVerifiedOrg -> withActiveSubscription", async () => {
    const user = makeUser({ orgVerified: true });
    vi.mocked(resolveUser).mockResolvedValue(user);
    vi.mocked(prisma.organization.findUnique).mockResolvedValue({
      subscriptionStatus: "active",
      trialEndsAt: null,
    } as any);

    const innerHandler = vi.fn().mockResolvedValue(apiSuccess({ ok: true }));
    const guarded = withAuth(
      withVerifiedOrg(withActiveSubscription(innerHandler))
    );

    const res = await guarded(fakeRequest(), fakeCtx);
    expect(res.status).toBe(200);
    expect(innerHandler).toHaveBeenCalledOnce();
  });
});
