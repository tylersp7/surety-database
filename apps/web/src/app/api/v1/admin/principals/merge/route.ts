import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { withAuth, withPlatformAdmin, apiSuccess, apiError } from "@/lib/api";
import { logAudit } from "@/lib/audit";
import { z } from "zod";
import { createLogger } from "@/lib/logger";

const MergePrincipalsSchema = z.object({
  keepId: z.string().uuid(),
  mergeId: z.string().uuid(),
});

/**
 * POST /api/v1/admin/principals/merge — Merge duplicate principals.
 *
 * Reassigns all reports, aliases, identifiers, disputes, and match feedback
 * from mergeId → keepId, then soft-deletes the merged principal.
 * Platform admin only.
 */
export const POST = withAuth(
  withPlatformAdmin(async (req: NextRequest, { user }) => {
    try {
      const body = await req.json();
      const { keepId, mergeId } = MergePrincipalsSchema.parse(body);

      if (keepId === mergeId) {
        return apiError("VALIDATION_ERROR", "Cannot merge a principal with itself", 400);
      }

      // Verify both principals exist
      const [keep, merge] = await Promise.all([
        prisma.principal.findUnique({ where: { id: keepId } }),
        prisma.principal.findUnique({ where: { id: mergeId } }),
      ]);

      if (!keep) {
        return apiError("NOT_FOUND", "Keep principal not found", 404);
      }
      if (!merge) {
        return apiError("NOT_FOUND", "Merge principal not found", 404);
      }

      // Check for FEIN conflicts
      let feinConflict = false;
      if (keep.fein && merge.fein && keep.fein !== merge.fein) {
        feinConflict = true;
      }

      // Build the principal update data — copy missing fields from merged entity
      const keepUpdate: Record<string, unknown> = {};
      if (!keep.fein && merge.fein) keepUpdate.fein = merge.fein;
      if (!keep.fein && merge.feinIsValid !== null) {
        keepUpdate.feinIsValid = merge.feinIsValid;
        keepUpdate.feinValidatedAt = merge.feinValidatedAt;
        keepUpdate.feinValidProvider = merge.feinValidProvider;
      }
      if (!keep.spouseName && merge.spouseName) {
        keepUpdate.spouseName = merge.spouseName;
        keepUpdate.spouseNameNormalized = merge.spouseNameNormalized;
      }
      if (!keep.phoneNumber && merge.phoneNumber) keepUpdate.phoneNumber = merge.phoneNumber;
      if (!keep.dateOfBirth && merge.dateOfBirth) keepUpdate.dateOfBirth = merge.dateOfBirth;
      if (!keep.address1 && merge.address1) {
        keepUpdate.address1 = merge.address1;
        keepUpdate.address2 = merge.address2;
        keepUpdate.city = merge.city;
        keepUpdate.addressState = merge.addressState;
        keepUpdate.zip = merge.zip;
      }

      // Reassign all related records in a transaction
      const txOps = [
        // Move reports
        prisma.report.updateMany({
          where: { principalId: mergeId },
          data: { principalId: keepId },
        }),
        // Move aliases (add merged principal's name as alias on keep)
        prisma.principalAlias.updateMany({
          where: { principalId: mergeId },
          data: { principalId: keepId },
        }),
        // Create an alias for the merged principal's canonical name
        prisma.principalAlias.create({
          data: {
            principalId: keepId,
            alias: merge.canonicalName,
            aliasNormalized: merge.nameNormalized,
          },
        }),
        // Move identifiers
        prisma.principalIdentifier.updateMany({
          where: { principalId: mergeId },
          data: { principalId: keepId },
        }),
        // Move associates
        prisma.principalAssociate.updateMany({
          where: { principalId: mergeId },
          data: { principalId: keepId },
        }),
        // Move disputes
        prisma.dispute.updateMany({
          where: { principalId: mergeId },
          data: { principalId: keepId },
        }),
        // Move match feedback
        prisma.principalMatchFeedback.updateMany({
          where: { principalId: mergeId },
          data: { principalId: keepId },
        }),
        // Soft-delete the merged principal by renaming
        prisma.principal.update({
          where: { id: mergeId },
          data: {
            canonicalName: `[MERGED] ${merge.canonicalName}`,
            nameNormalized: `merged_${merge.nameNormalized}`,
          },
        }),
      ];

      // Update kept principal with inherited fields
      if (Object.keys(keepUpdate).length > 0) {
        txOps.push(
          prisma.principal.update({
            where: { id: keepId },
            data: keepUpdate,
          })
        );
      }

      await prisma.$transaction(txOps);

      logAudit(user, "principal_merge", req, {
        keepId,
        mergeId,
        keepName: keep.canonicalName,
        mergeName: merge.canonicalName,
        feinConflict,
        fieldsInherited: Object.keys(keepUpdate),
      });

      return apiSuccess({
        keepId,
        mergeId,
        message: `Merged "${merge.canonicalName}" into "${keep.canonicalName}"`,
        fieldsInherited: Object.keys(keepUpdate),
        ...(feinConflict ? {
          warning: `FEIN conflict: kept ${keep.fein}, merged entity had ${merge.fein}. Review for potential fraud.`,
        } : {}),
      });
    } catch (err) {
      if (err instanceof Error && err.name === "ZodError") {
        return apiError("VALIDATION_ERROR", "Invalid request body", 400, err);
      }
      createLogger("admin/principals/merge", req).error("Failed to merge principals", err instanceof Error ? err : undefined);
      return apiError("INTERNAL_ERROR", "Failed to merge principals", 500);
    }
  })
);
