import { prisma } from "@/lib/db";
import { getSupabase } from "@/lib/supabase";
import { withCronLogging } from "@/lib/cron";
import { REPORT_DISPLAY_WINDOW_YEARS } from "@surety/shared";

/**
 * Quarantined files are deleted after 30 days (security risk, no valid use).
 */
const QUARANTINE_RETENTION_DAYS = 30;

/**
 * Max evidence records to process per run to avoid timeout.
 */
const BATCH_SIZE = 100;

/**
 * GET /api/v1/cron/retention-policy — Enforce evidence retention policies.
 *
 * Two policies:
 * 1. Delete evidence from reports older than 7 years (matches display window)
 * 2. Delete quarantined evidence older than 30 days (security risk)
 *
 * Runs weekly.
 */
export const GET = withCronLogging("retention-policy", async (_req, log) => {
  let expiredDeleted = 0;
  let quarantinedDeleted = 0;
  let feinCacheDeleted = 0;
  let storageErrors = 0;

  const supabase = getSupabase();

  // Policy 1: Evidence from reports older than the display window
  const retentionCutoff = new Date();
  retentionCutoff.setFullYear(
    retentionCutoff.getFullYear() - REPORT_DISPLAY_WINDOW_YEARS
  );

  const expiredEvidence = await prisma.evidenceAttachment.findMany({
    where: {
      report: {
        eventDate: { lt: retentionCutoff },
      },
    },
    select: { id: true, storageKey: true },
    take: BATCH_SIZE,
  });

  for (const evidence of expiredEvidence) {
    const { error } = await supabase.storage
      .from("evidence")
      .remove([evidence.storageKey]);

    if (error) {
      log.warn("Failed to delete expired evidence from storage", {
        evidenceId: evidence.id,
        error: error.message,
      });
      storageErrors++;
    }

    await prisma.evidenceAttachment.delete({
      where: { id: evidence.id },
    });
    expiredDeleted++;
  }

  // Policy 2: Quarantined files older than 30 days
  const quarantineCutoff = new Date(
    Date.now() - QUARANTINE_RETENTION_DAYS * 24 * 60 * 60 * 1000
  );

  const quarantinedEvidence = await prisma.evidenceAttachment.findMany({
    where: {
      scanStatus: "quarantined",
      uploadedAt: { lt: quarantineCutoff },
    },
    select: { id: true, storageKey: true },
    take: BATCH_SIZE,
  });

  for (const evidence of quarantinedEvidence) {
    const { error } = await supabase.storage
      .from("evidence")
      .remove([evidence.storageKey]);

    if (error) {
      log.warn("Failed to delete quarantined evidence from storage", {
        evidenceId: evidence.id,
        error: error.message,
      });
      storageErrors++;
    }

    await prisma.evidenceAttachment.delete({
      where: { id: evidence.id },
    });
    quarantinedDeleted++;
  }

  // Policy 3: Expired FEIN validation cache entries
  const feinCacheResult = await prisma.feinValidationCache.deleteMany({
    where: {
      expiresAt: { lt: new Date() },
    },
  });
  feinCacheDeleted = feinCacheResult.count;
  if (feinCacheDeleted > 0) {
    log.info("Cleaned up expired FEIN cache entries", { feinCacheDeleted });
  }

  // Audit log if anything was deleted
  if (expiredDeleted > 0 || quarantinedDeleted > 0 || feinCacheDeleted > 0) {
    await prisma.auditLog
      .create({
        data: {
          action: "download_evidence",
          metadata: {
            operation: "retention_policy",
            expiredDeleted,
            quarantinedDeleted,
            feinCacheDeleted,
            storageErrors,
          },
        },
      })
      .catch((err) => {
        log.warn("Failed to write retention audit entry", {
          error: String(err),
        });
      });
  }

  return { expiredDeleted, quarantinedDeleted, feinCacheDeleted, storageErrors };
});
