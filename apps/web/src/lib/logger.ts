import { NextRequest } from "next/server";

/**
 * Lightweight structured logger for Vercel serverless.
 *
 * Extracts the Vercel request ID (x-vercel-id) for log correlation.
 * All output goes to stdout/stderr (picked up by Vercel Logs).
 *
 * Usage:
 *   const log = createLogger("search/principals", req);
 *   log.info("Starting search", { query });
 *   log.error("Failed", err);
 *
 * Or without a request (for background tasks):
 *   const log = createLogger("audit-mirror");
 *   log.warn("Storage unreachable");
 */

interface Logger {
  info: (msg: string, meta?: Record<string, unknown>) => void;
  warn: (msg: string, meta?: Record<string, unknown>) => void;
  error: (msg: string, errOrMeta?: unknown) => void;
}

export function createLogger(scope: string, req?: NextRequest): Logger {
  const requestId = req?.headers.get("x-vercel-id") ?? req?.headers.get("x-request-id") ?? undefined;

  function format(level: string, msg: string, meta?: Record<string, unknown>): string {
    const parts: Record<string, unknown> = {
      level,
      scope,
      msg,
      ...(requestId ? { requestId } : {}),
      ...(meta ?? {}),
      ts: new Date().toISOString(),
    };
    return JSON.stringify(parts);
  }

  return {
    info(msg, meta) {
      console.log(format("info", msg, meta));
    },
    warn(msg, meta) {
      console.warn(format("warn", msg, meta));
    },
    error(msg, errOrMeta) {
      if (errOrMeta instanceof Error) {
        console.error(format("error", msg, {
          error: errOrMeta.message,
          stack: errOrMeta.stack?.split("\n").slice(0, 3).join(" | "),
        }));
      } else if (typeof errOrMeta === "object" && errOrMeta !== null) {
        console.error(format("error", msg, errOrMeta as Record<string, unknown>));
      } else {
        console.error(format("error", msg, errOrMeta != null ? { detail: String(errOrMeta) } : undefined));
      }
    },
  };
}
