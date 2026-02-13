/**
 * Search result caching via Upstash Redis.
 *
 * Cache key: search:{orgId}:{sha256(queryParams)}
 * TTL: 60 seconds (short — data freshness matters)
 *
 * Gracefully no-ops if Redis is not configured.
 */

import { Redis } from "@upstash/redis";

const CACHE_TTL_SECONDS = 60;

let redis: Redis | null = null;

function getRedis(): Redis | null {
  if (!redis) {
    const url = process.env.UPSTASH_REDIS_REST_URL;
    const token = process.env.UPSTASH_REDIS_REST_TOKEN;
    if (!url || !token) return null;
    redis = new Redis({ url, token });
  }
  return redis;
}

/**
 * Generate a stable cache key from org ID and query parameters.
 * Uses Web Crypto API (available in all modern runtimes).
 */
async function cacheKey(orgId: string, queryParams: Record<string, unknown>): Promise<string> {
  const payload = JSON.stringify(queryParams);
  const encoder = new TextEncoder();
  const data = encoder.encode(payload);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  const hashHex = hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
  return `search:${orgId}:${hashHex}`;
}

/**
 * Get cached search results. Returns null on miss or if Redis is unavailable.
 */
export async function getCachedSearch<T>(
  orgId: string,
  queryParams: Record<string, unknown>
): Promise<T | null> {
  const r = getRedis();
  if (!r) return null;

  try {
    const key = await cacheKey(orgId, queryParams);
    const cached = await r.get<T>(key);
    return cached;
  } catch {
    return null;
  }
}

/**
 * Cache search results with a 60-second TTL.
 * Fire-and-forget — errors are silently ignored.
 */
export async function setCachedSearch(
  orgId: string,
  queryParams: Record<string, unknown>,
  data: unknown
): Promise<void> {
  const r = getRedis();
  if (!r) return;

  try {
    const key = await cacheKey(orgId, queryParams);
    await r.set(key, data, { ex: CACHE_TTL_SECONDS });
  } catch {
    // Silently ignore cache write failures
  }
}
