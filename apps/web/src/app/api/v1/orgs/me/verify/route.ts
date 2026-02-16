import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { withAuth, apiSuccess, apiError } from "@/lib/api";
import { createLogger } from "@/lib/logger";

/**
 * POST /api/v1/orgs/me/verify — Submit verification documents (org_admin only).
 * Sets org status to "pending" (already default, but ensures re-submission works).
 *
 * Triggers n8n verification workflow via webhook for automated NPN/NAIC checks.
 */
export const POST = withAuth(async (_req, { user }) => {
  if (user.role !== "org_admin") {
    return apiError("FORBIDDEN", "Only org admins can submit verification", 403);
  }

  const org = await prisma.organization.update({
    where: { id: user.orgId },
    data: {
      verificationStatus: "pending",
      verificationNotes: "Verification documents submitted, awaiting review.",
      onboardingStep: "verification_requested",
    },
    select: {
      id: true,
      legalName: true,
      orgType: true,
      verificationStatus: true,
      npn: true,
      naicCode: true,
      state: true,
    },
  });

  // Fire-and-forget: trigger n8n org verification workflow
  triggerVerificationWorkflow(org);

  return apiSuccess({
    orgId: org.id,
    verificationStatus: org.verificationStatus,
  });
});

/**
 * Trigger the n8n org verification workflow via webhook.
 * Non-blocking — failures are logged but don't affect the response.
 *
 * The n8n workflow should:
 * 1. Validate NPN via NIPR lookup (for agencies)
 * 2. Validate NAIC code (for carriers)
 * 3. Notify platform admins for final approval
 * 4. Auto-reject if validation fails
 */
function triggerVerificationWorkflow(org: Record<string, unknown>) {
  const webhookUrl = process.env.N8N_VERIFICATION_WEBHOOK_URL;
  if (!webhookUrl) {
    createLogger("orgs/me/verify").warn("N8N_VERIFICATION_WEBHOOK_URL not configured — skipping workflow trigger");
    return;
  }

  fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      event: "org_verification_submitted",
      org,
      callbackUrl: `${process.env.NEXT_PUBLIC_APP_URL}/api/v1/admin/orgs/${org.id}/verify`,
      timestamp: new Date().toISOString(),
    }),
  }).catch((err) => {
    createLogger("orgs/me/verify").error("Failed to trigger n8n workflow", err instanceof Error ? err : undefined);
  });
}
