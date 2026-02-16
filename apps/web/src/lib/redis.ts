/**
 * Shared Upstash Redis singleton.
 *
 * Used by search-cache.ts and rate-limit.ts to avoid creating
 * duplicate Redis connections.
 */

import { Redis } from "@upstash/redis";

let _redis: Redis | null = null;

/** Get the shared Upstash Redis client, or null if not configured. */
export function getRedis(): Redis | null {
  if (!_redis) {
    const url = process.env.UPSTASH_REDIS_REST_URL;
    const token = process.env.UPSTASH_REDIS_REST_TOKEN;
    if (!url || !token) return null;
    _redis = new Redis({ url, token });
  }
  return _redis;
}
