import { Ratelimit } from "@upstash/ratelimit";
import { getRedis } from "./redis";

type WindowSpec = `${number} ${"s" | "m" | "h" | "d"}`;
type LimitsMap = Record<string, { requests: number; window: WindowSpec }>;

// Per-org rate limits by subscription plan (requests per hour)
const SEARCH_LIMITS: LimitsMap = {
  starter: { requests: 100, window: "1 h" },
  professional: { requests: 500, window: "1 h" },
  enterprise: { requests: 2000, window: "1 h" },
};

// Per-org evidence download limits (prevents mass scraping)
const DOWNLOAD_LIMITS: LimitsMap = {
  starter: { requests: 50, window: "1 h" },
  professional: { requests: 200, window: "1 h" },
  enterprise: { requests: 1000, window: "1 h" },
};

const limiters = new Map<string, Ratelimit>();

function getLimiter(scope: string, plan: string, limits: LimitsMap = SEARCH_LIMITS): Ratelimit | null {
  const r = getRedis();
  if (!r) return null;

  const key = `${scope}:${plan}`;
  if (!limiters.has(key)) {
    const config = limits[plan] ?? limits.starter;
    limiters.set(
      key,
      new Ratelimit({
        redis: r,
        limiter: Ratelimit.slidingWindow(config.requests, config.window),
        prefix: `ratelimit:${scope}`,
      })
    );
  }
  return limiters.get(key)!;
}

export type RateLimitResult = {
  success: boolean;
  limit: number;
  remaining: number;
  reset: number;
};

/**
 * Check rate limit for an org. Returns headers to attach to response.
 *
 * If Upstash is not configured and `failClosed` is true, requests are denied.
 * Use `failClosed: true` for sensitive/write routes (disputes, reports, auth).
 * Read-only routes default to failing open.
 */
export async function checkRateLimit(
  scope: string,
  orgId: string,
  plan: string | null,
  { failClosed = false }: { failClosed?: boolean } = {}
): Promise<RateLimitResult> {
  const effectivePlan = plan ?? "starter";
  const limiter = getLimiter(scope, effectivePlan);

  if (!limiter) {
    if (process.env.NODE_ENV !== "test") {
      console.warn(
        `[rate-limit] Upstash Redis not configured — rate limiting ${failClosed ? "blocking requests (fail-closed)" : "disabled (fail-open)"} for scope "${scope}"`
      );
    }
    return { success: !failClosed, limit: 0, remaining: 0, reset: 0 };
  }

  return limiter.limit(orgId);
}

/**
 * Check download rate limit for an org. Prevents mass evidence scraping.
 *
 * Downloads are sensitive — fails closed when Upstash is absent.
 */
export async function checkDownloadRateLimit(
  orgId: string,
  plan: string | null
): Promise<RateLimitResult> {
  const effectivePlan = plan ?? "starter";
  const limiter = getLimiter("download", effectivePlan, DOWNLOAD_LIMITS);

  if (!limiter) {
    if (process.env.NODE_ENV !== "test") {
      console.warn(
        "[rate-limit] Upstash Redis not configured — download rate limiting blocking requests (fail-closed)"
      );
    }
    return { success: false, limit: 0, remaining: 0, reset: 0 };
  }

  return limiter.limit(orgId);
}

/** Build standard rate limit response headers */
export function rateLimitHeaders(result: RateLimitResult): Record<string, string> {
  return {
    "X-RateLimit-Limit": String(result.limit),
    "X-RateLimit-Remaining": String(result.remaining),
    "X-RateLimit-Reset": String(result.reset),
  };
}
