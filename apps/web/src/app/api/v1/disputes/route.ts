import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { apiSuccess, apiError, parseBody } from "@/lib/api";
import { CreateDisputeSchema } from "@surety/shared";

/**
 * POST /api/v1/disputes — Public endpoint (no auth required).
 * Submit a dispute against a report or principal.
 *
 * Rate-limited in production via Vercel/middleware.
 */
export async function POST(req: NextRequest) {
  try {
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

    return apiSuccess(
      { disputeId: dispute.id, status: dispute.status },
      201
    );
  } catch (err) {
    if (err instanceof Error && err.name === "ZodError") {
      return apiError("VALIDATION_ERROR", "Invalid request body", 400, err);
    }
    console.error("[disputes POST]", err);
    return apiError("INTERNAL_ERROR", "Failed to submit dispute", 500);
  }
}
