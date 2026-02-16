import { prisma } from "@/lib/db";
import {
  withAuth,
  withVerifiedOrg,
  apiSuccess,
  apiError,
  parseBody,
} from "@/lib/api";
import { MatchFeedbackSchema } from "@surety/shared";
import { logAudit } from "@/lib/audit";
import { createLogger } from "@/lib/logger";

/**
 * POST /api/v1/search/principals/feedback
 *
 * Records whether a reporter confirmed or rejected a principal match
 * during report creation. This feedback is used to improve the
 * matching algorithm over time.
 */
export const POST = withAuth(
  withVerifiedOrg(async (req, { user }) => {
    try {
      const data = await parseBody(req, MatchFeedbackSchema);

      const feedback = await prisma.principalMatchFeedback.create({
        data: {
          principalId: data.principalId,
          searchQuery: data.searchQuery,
          matchTier: data.matchTier,
          matchScore: data.matchScore,
          confirmed: data.confirmed,
          userId: user.userId,
          orgId: user.orgId,
        },
      });

      logAudit(user, "match_feedback", req, {
        principalId: data.principalId,
        confirmed: data.confirmed,
        matchTier: data.matchTier,
      });

      return apiSuccess({ id: feedback.id }, 201);
    } catch (err) {
      if (err instanceof Error && err.name === "ZodError") {
        return apiError("VALIDATION_ERROR", "Invalid request body", 400, err);
      }
      createLogger("search/principals/feedback", req).error("Failed to save match feedback", err instanceof Error ? err : undefined);
      return apiError("INTERNAL_ERROR", "Failed to save match feedback", 500);
    }
  })
);
