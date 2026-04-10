import { NextRequest, NextResponse } from "next/server";
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import { prisma } from "@/lib/db";
import { apiSuccess, apiError, parseBody } from "@/lib/api";
import { CreateDisputeSchema } from "@surety/shared";
import { sendNotification } from "@/lib/notify";
import { createLogger } from "@/lib/logger";

// ---------------------------------------------------------------------------
// IP-based rate limiter for this public endpoint (5 req / hour, sliding window)
// ---------------------------------------------------------------------------
let ipRateLimiter: Ratelimit | null | undefined;

function getIpRateLimiter(): Ratelimit | null {
  if (ipRateLimiter !== undefined) return ipRateLimiter;

  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) {
    ipRateLimiter = null;
    return null;
  }

  ipRateLimiter = new Ratelimit({
    redis: new Redis({ url, token }),
    limiter: Ratelimit.slidingWindow(5, "1 h"),
    prefix: "ratelimit:disputes:ip",
  });
  return ipRateLimiter;
}

/**
 * POST /api/v1/disputes — Public endpoint (no auth required).
 * Submit a dispute against a report or principal.
 *
 * IP-based rate limiting: 5 requests per hour per IP (sliding window).
 */
export async function POST(req: NextRequest) {
  try {
    // --- IP-based rate limiting (fail-closed: deny if Upstash absent) ---
    const limiter = getIpRateLimiter();
    if (limiter) {
      const forwarded = req.headers.get("x-forwarded-for");
      const ip =
        (forwarded ? forwarded.split(",")[0].trim() : null) ??
        req.headers.get("x-real-ip") ??
        "unknown";

      const result = await limiter.limit(ip);

      if (!result.success) {
        return NextResponse.json(
          { error: { code: "RATE_LIMITED", message: "Too many requests — try again later" } },
          {
            status: 429,
            headers: {
              "X-RateLimit-Limit": String(result.limit),
              "X-RateLimit-Remaining": String(result.remaining),
              "X-RateLimit-Reset": String(result.reset),
            },
          }
        );
      }
    } else {
      // Fail closed: disputes is a sensitive public endpoint
      if (process.env.NODE_ENV !== "test") {
        const log = createLogger("disputes", req);
        log.warn("Upstash Redis not configured — dispute submissions blocked (fail-closed)");
      }
      return NextResponse.json(
        { error: { code: "SERVICE_UNAVAILABLE", message: "Service temporarily unavailable" } },
        { status: 503 }
      );
    }

    const data = await parseBody(req, CreateDisputeSchema);

    // Verify referenced report/principal exists
    if (data.reportId) {
      const report = await prisma.report.findUnique({
        where: { id: data.reportId },
        select: { id: true, status: true },
      });
      if (!report || !["published", "amended"].includes(report.status)) {
        return apiError("NOT_FOUND", "Report not found or not published", 404);
      }
    }

    if (data.principalId) {
      const principal = await prisma.principal.findUnique({
        where: { id: data.principalId },
        select: { id: true },
      });
      if (!principal) {
        return apiError("NOT_FOUND", "Principal not found", 404);
      }
    }

    const dispute = await prisma.dispute.create({
      data: {
        reportId: data.reportId,
        principalId: data.principalId,
        submitterName: data.submitterName,
        submitterEmail: data.submitterEmail,
        relationshipToPrincipal: data.relationshipToPrincipal,
        statement: data.statement,
        status: "open",
      },
    });

    // Audit log for public/anonymous dispute creation
    const forwarded = req.headers.get("x-forwarded-for");
    const ip =
      (forwarded ? forwarded.split(",")[0].trim() : null) ??
      req.headers.get("x-real-ip") ??
      "unknown";
    const log = createLogger("disputes", req);
    log.info("Dispute created", { disputeId: dispute.id, reportId: data.reportId, ip });

    // Notify reporting org's compliance contact via n8n
    if (data.reportId) {
      const reportWithOrg = await prisma.report.findUnique({
        where: { id: data.reportId },
        select: { reportingOrgId: true, principal: { select: { canonicalName: true } } },
      });
      if (reportWithOrg) {
        sendNotification("dispute_filed", {
          disputeId: dispute.id,
          reportId: data.reportId,
          reportingOrgId: reportWithOrg.reportingOrgId,
          principalName: reportWithOrg.principal?.canonicalName,
          submitterName: data.submitterName,
        });
      }
    }

    return apiSuccess(
      { disputeId: dispute.id, status: dispute.status },
      201
    );
  } catch (err) {
    if (err instanceof Error && err.name === "ZodError") {
      return apiError("VALIDATION_ERROR", "Invalid request body", 400, err);
    }
    createLogger("disputes", req).error("Failed to submit dispute", err instanceof Error ? err : undefined);
    return apiError("INTERNAL_ERROR", "Failed to submit dispute", 500);
  }
}
