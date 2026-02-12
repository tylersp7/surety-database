import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createLogger } from "@/lib/logger";

// Mock NextRequest-like object with a headers Map that has .get()
function makeFakeRequest(headers: Record<string, string>) {
  return {
    headers: new Map(Object.entries(headers)),
  } as unknown as import("next/server").NextRequest;
}

describe("createLogger", () => {
  let logSpy: ReturnType<typeof vi.spyOn>;
  let warnSpy: ReturnType<typeof vi.spyOn>;
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns an object with info, warn, error methods", () => {
    const log = createLogger("test-scope");

    expect(typeof log.info).toBe("function");
    expect(typeof log.warn).toBe("function");
    expect(typeof log.error).toBe("function");
  });

  it("info calls console.log with structured JSON", () => {
    const log = createLogger("search/principals");
    log.info("Starting search", { query: "acme" });

    expect(logSpy).toHaveBeenCalledOnce();
    const output = JSON.parse(logSpy.mock.calls[0][0] as string);
    expect(output.level).toBe("info");
    expect(output.scope).toBe("search/principals");
    expect(output.msg).toBe("Starting search");
    expect(output.query).toBe("acme");
    expect(output.ts).toBeDefined();
  });

  it("warn calls console.warn with structured JSON", () => {
    const log = createLogger("audit-mirror");
    log.warn("Storage unreachable");

    expect(warnSpy).toHaveBeenCalledOnce();
    const output = JSON.parse(warnSpy.mock.calls[0][0] as string);
    expect(output.level).toBe("warn");
    expect(output.scope).toBe("audit-mirror");
    expect(output.msg).toBe("Storage unreachable");
  });

  it("error handles Error objects (extracts message and stack)", () => {
    const log = createLogger("api/reports");
    const testError = new Error("Database connection failed");

    log.error("Operation failed", testError);

    expect(errorSpy).toHaveBeenCalledOnce();
    const output = JSON.parse(errorSpy.mock.calls[0][0] as string);
    expect(output.level).toBe("error");
    expect(output.scope).toBe("api/reports");
    expect(output.msg).toBe("Operation failed");
    expect(output.error).toBe("Database connection failed");
    expect(output.stack).toBeDefined();
    // Stack is truncated to first 3 lines joined by " | "
    expect(output.stack).toContain(" | ");
  });

  it("error handles plain objects as metadata", () => {
    const log = createLogger("api/reports");

    log.error("Validation failed", { field: "bondAmount", code: "INVALID" });

    expect(errorSpy).toHaveBeenCalledOnce();
    const output = JSON.parse(errorSpy.mock.calls[0][0] as string);
    expect(output.level).toBe("error");
    expect(output.msg).toBe("Validation failed");
    expect(output.field).toBe("bondAmount");
    expect(output.code).toBe("INVALID");
  });

  it("error handles primitive values as detail", () => {
    const log = createLogger("api/reports");

    log.error("Unexpected value", "some string detail");

    expect(errorSpy).toHaveBeenCalledOnce();
    const output = JSON.parse(errorSpy.mock.calls[0][0] as string);
    expect(output.level).toBe("error");
    expect(output.msg).toBe("Unexpected value");
    expect(output.detail).toBe("some string detail");
  });

  it("error with no second argument produces clean output", () => {
    const log = createLogger("api/reports");

    log.error("Something broke");

    expect(errorSpy).toHaveBeenCalledOnce();
    const output = JSON.parse(errorSpy.mock.calls[0][0] as string);
    expect(output.level).toBe("error");
    expect(output.msg).toBe("Something broke");
    expect(output).not.toHaveProperty("detail");
    expect(output).not.toHaveProperty("error");
  });

  it("extracts request ID from x-vercel-id header", () => {
    const req = makeFakeRequest({ "x-vercel-id": "iad1::abc123" });
    const log = createLogger("search/principals", req);

    log.info("test message");

    const output = JSON.parse(logSpy.mock.calls[0][0] as string);
    expect(output.requestId).toBe("iad1::abc123");
  });

  it("falls back to x-request-id header when x-vercel-id is absent", () => {
    const req = makeFakeRequest({ "x-request-id": "fallback-456" });
    const log = createLogger("search/principals", req);

    log.info("test message");

    const output = JSON.parse(logSpy.mock.calls[0][0] as string);
    expect(output.requestId).toBe("fallback-456");
  });

  it("omits requestId when no request is provided", () => {
    const log = createLogger("background-task");

    log.info("doing work");

    const output = JSON.parse(logSpy.mock.calls[0][0] as string);
    expect(output).not.toHaveProperty("requestId");
  });
});
