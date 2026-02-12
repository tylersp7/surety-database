import { NextRequest, NextResponse } from "next/server";
import type { RequestUser } from "@surety/shared";
import type { UserRole } from "@surety/shared";
import { resolveUser } from "./auth";
import { prisma } from "./db";

// ─── Types ──────────────────────────────────────────────

type ApiContext = {
  params: Promise<Record<string, string>>;
};

/** Handler that receives an authenticated user */
type AuthenticatedHandler = (
  req: NextRequest,
  ctx: ApiContext & { user: RequestUser }
) => Promise<NextResponse>;

/** Standard unauthenticated handler */
type PublicHandler = (
  req: NextRequest,
  ctx: ApiContext
) => Promise<NextResponse>;

// ─── Response Helpers ───────────────────────────────────

export function apiError(
  code: string,
  message: string,
  status: number,
  details?: unknown
) {
  return NextResponse.json({ error: { code, message, details } }, { status });
}

export function apiSuccess<T>(data: T, status = 200) {
  return NextResponse.json({ data }, { status });
}

// ─── Guard Wrappers ─────────────────────────────────────

/**
 * Require authentication. Resolves Clerk JWT → local user.
 * Returns 401 if not authenticated.
 */
export function withAuth(handler: AuthenticatedHandler) {
  return async (req: NextRequest, ctx: ApiContext): Promise<NextResponse> => {
    const user = await resolveUser();
    if (!user) {
      return apiError("UNAUTHORIZED", "Authentication required", 401);
    }
    return handler(req, { ...ctx, user });
  };
}

/**
 * Require a verified organization. Must be used after withAuth.
 * Returns 403 if org is not verified.
 */
export function withVerifiedOrg(handler: AuthenticatedHandler) {
  return async (
    req: NextRequest,
    ctx: ApiContext & { user: RequestUser }
  ): Promise<NextResponse> => {
    if (!ctx.user.orgVerified) {
      return apiError(
        "ORG_NOT_VERIFIED",
        "Organization must be verified to access this resource",
        403
      );
    }
    return handler(req, ctx);
  };
}

/**
 * Require specific user roles. Must be used after withAuth.
 * Returns 403 if user role doesn't match.
 */
export function withRoles(...roles: UserRole[]) {
  return (handler: AuthenticatedHandler) => {
    return async (
      req: NextRequest,
      ctx: ApiContext & { user: RequestUser }
    ): Promise<NextResponse> => {
      if (!roles.includes(ctx.user.role)) {
        return apiError(
          "FORBIDDEN",
          "You do not have permission to access this resource",
          403
        );
      }
      return handler(req, ctx);
    };
  };
}

/**
 * Require an active subscription (trialing or active).
 * Returns 402 if no active subscription. Must be used after withAuth.
 */
export function withActiveSubscription(handler: AuthenticatedHandler) {
  return async (
    req: NextRequest,
    ctx: ApiContext & { user: RequestUser }
  ): Promise<NextResponse> => {
    const org = await prisma.organization.findUnique({
      where: { id: ctx.user.orgId },
      select: { subscriptionStatus: true, trialEndsAt: true },
    });

    const status = org?.subscriptionStatus;
    const isActive = status === "active" || status === "trialing";

    if (!isActive) {
      return apiError(
        "SUBSCRIPTION_REQUIRED",
        "An active subscription is required to access this resource",
        402
      );
    }
    return handler(req, ctx);
  };
}

/**
 * Compose guards: applies them left-to-right.
 *
 * Usage:
 * ```ts
 * export const GET = withAuth(
 *   withVerifiedOrg(
 *     withRoles("org_admin", "compliance")(
 *       async (req, { user }) => { ... }
 *     )
 *   )
 * );
 * ```
 */

// ─── Request Parsing ────────────────────────────────────

/**
 * Parse and validate JSON body against a Zod schema.
 */
export async function parseBody<T>(
  req: NextRequest,
  schema: { parse: (data: unknown) => T }
): Promise<T> {
  const body = await req.json();
  return schema.parse(body);
}

/**
 * Parse URL search params against a Zod schema.
 */
export function parseQuery<T>(
  req: NextRequest,
  schema: { parse: (data: unknown) => T }
): T {
  const params = Object.fromEntries(req.nextUrl.searchParams.entries());
  return schema.parse(params);
}
