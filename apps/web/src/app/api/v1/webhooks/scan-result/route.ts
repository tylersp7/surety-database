import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { apiSuccess, apiError } from "@/lib/api";
import { z } from "zod";
import { createLogger } from "@/lib/logger";

const ScanResultSchema = z.object({
  evidenceId: z.string().uuid(),
  status: z.enum(["clean", "quarantined"]),
  details: z.string().optional(),
});

/**
 * POST /api/v1/webhooks/scan-result — n8n calls back with virus scan results.
 * Protected by a shared secret in the Authorization header.
 */
export async function POST(req: NextRequest) {
  // Verify webhook secret
  const authHeader = req.headers.get("authorization");
  const expectedSecret = process.env.N8N_WEBHOOK_SECRET;
  if (!expectedSecret || authHeader !== `Bearer ${expectedSecret}`) {
    return apiError("UNAUTHORIZED", "Invalid webhook secret", 401);
  }

  try {
    const body = await req.json();
    const data = ScanResultSchema.parse(body);

    const evidence = await prisma.evidenceAttachment.update({
      where: { id: data.evidenceId },
      data: { scanStatus: data.status },
    });

    // If quarantined, we could delete from storage or flag the report
    if (data.status === "quarantined") {
      createLogger("webhooks/scan-result", req).warn("Evidence quarantined", { evidenceId: data.evidenceId, details: data.details });
    }

    return apiSuccess({ evidenceId: evidence.id, scanStatus: evidence.scanStatus });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return apiError("VALIDATION_ERROR", "Invalid scan result", 400, err);
    }
    createLogger("webhooks/scan-result", req).error("Failed to process scan result", err instanceof Error ? err : undefined);
    return apiError("INTERNAL_ERROR", "Failed to process scan result", 500);
  }
}
