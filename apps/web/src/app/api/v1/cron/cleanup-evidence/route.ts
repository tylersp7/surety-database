import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getSupabase } from "@/lib/supabase";
import { createLogger } from "@/lib/logger";

const ORPHAN_AGE_HOURS = 24;
const MAX_DELETIONS_PER_RUN = 200;
const STORAGE_LIST_LIMIT = 100;
const BUCKET_NAME = "evidence";
// The top-level folder inside the bucket that holds all evidence files.
// Upload keys are formatted as: evidence/{orgId}/{reportId}/{uuid}_{filename}
const ROOT_PREFIX = "evidence";

/**
 * GET /api/v1/cron/cleanup-evidence -- Delete orphaned evidence files from
 * Supabase Storage.
 *
 * An orphan is a file that was uploaded (via a signed URL) but never confirmed
 * with a matching EvidenceAttachment DB record.  This can happen when a user
 * abandons the upload flow, the browser crashes, or the confirm request fails.
 *
 * Runs daily at 03:00 UTC (see vercel.json).
 * Protected by CRON_SECRET header (Vercel sets this automatically).
 */
export async function GET(req: NextRequest) {
  const authHeader = req.headers.get("authorization");
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const log = createLogger("cron/cleanup-evidence", req);
  const cutoff = new Date(Date.now() - ORPHAN_AGE_HOURS * 60 * 60 * 1000);

  let scannedFolders = 0;
  let scannedFiles = 0;
  let orphansDeleted = 0;
  let errors = 0;

  try {
    const supabase = getSupabase();

    // Step 1: List org-level folders under the root prefix.
    // Supabase Storage list() returns folders and files at the given path.
    // Folders appear as items with id = null.
    const orgFolders = await listAllItems(supabase, BUCKET_NAME, ROOT_PREFIX);

    if (orgFolders === null) {
      log.error("Failed to list org folders from Supabase Storage");
      return NextResponse.json(
        { error: "Storage unavailable" },
        { status: 503 }
      );
    }

    // Only process folders (org IDs), not stray files at the root level.
    const orgFolderNames = orgFolders
      .filter((item) => item.id === null)
      .map((item) => item.name);

    for (const orgFolder of orgFolderNames) {
      scannedFolders++;
      const orgPath = `${ROOT_PREFIX}/${orgFolder}`;

      // Step 2: List report-level folders within each org folder.
      const reportFolders = await listAllItems(supabase, BUCKET_NAME, orgPath);
      if (reportFolders === null) {
        log.warn("Failed to list report folders", { orgPath });
        errors++;
        continue;
      }

      const reportFolderNames = reportFolders
        .filter((item) => item.id === null)
        .map((item) => item.name);

      for (const reportFolder of reportFolderNames) {
        if (orphansDeleted >= MAX_DELETIONS_PER_RUN) break;

        scannedFolders++;
        const reportPath = `${orgPath}/${reportFolder}`;

        // Step 3: List actual files within the report folder.
        const files = await listAllItems(supabase, BUCKET_NAME, reportPath);
        if (files === null) {
          log.warn("Failed to list files in report folder", { reportPath });
          errors++;
          continue;
        }

        // Only process actual files (have a non-null id), skip sub-folders.
        const actualFiles = files.filter((f) => f.id !== null);
        if (actualFiles.length === 0) continue;

        // Filter to files older than the cutoff.
        const oldFiles = actualFiles.filter((f) => {
          const created = f.created_at ? new Date(f.created_at) : null;
          return created !== null && created < cutoff;
        });

        if (oldFiles.length === 0) continue;
        scannedFiles += oldFiles.length;

        // Step 4: Batch-check which storage keys exist in the DB.
        const storageKeys = oldFiles.map(
          (f) => `${reportPath}/${f.name}`
        );

        const existingKeys = await getExistingStorageKeys(storageKeys);

        const orphanKeys = storageKeys.filter(
          (key) => !existingKeys.has(key)
        );

        if (orphanKeys.length === 0) continue;

        // Step 5: Delete orphans, respecting the per-run cap.
        const toDelete = orphanKeys.slice(
          0,
          MAX_DELETIONS_PER_RUN - orphansDeleted
        );

        const { error: deleteError } = await supabase.storage
          .from(BUCKET_NAME)
          .remove(toDelete);

        if (deleteError) {
          log.warn("Failed to delete orphan files", {
            count: toDelete.length,
            error: deleteError.message,
          });
          errors++;
        } else {
          orphansDeleted += toDelete.length;
          log.info("Deleted orphan evidence files", {
            count: toDelete.length,
            folder: reportPath,
          });
        }
      }

      if (orphansDeleted >= MAX_DELETIONS_PER_RUN) break;
    }

    // Write a system-level audit entry for the cleanup operation
    if (orphansDeleted > 0) {
      await prisma.auditLog.create({
        data: {
          action: "download_evidence", // closest available action for evidence operations
          metadata: {
            operation: "cleanup_orphans",
            orphansDeleted,
            scannedFiles,
            scannedFolders,
          },
        },
      }).catch((err) => {
        log.warn("Failed to write cleanup audit entry", { error: String(err) });
      });
    }

    log.info("Evidence cleanup complete", {
      scannedFolders,
      scannedFiles,
      orphansDeleted,
      errors,
    });

    return NextResponse.json({
      scannedFolders,
      scannedFiles,
      orphansDeleted,
      errors,
    });
  } catch (err) {
    log.error(
      "Evidence cleanup failed",
      err instanceof Error ? err : undefined
    );
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

interface StorageItem {
  id: string | null;
  name: string;
  created_at: string | null;
}

/**
 * List all items (files and folders) at a given path in a Supabase Storage
 * bucket, paginating through results if needed.
 *
 * Returns null on failure so callers can handle gracefully.
 */
async function listAllItems(
  supabase: ReturnType<typeof getSupabase>,
  bucket: string,
  prefix: string
): Promise<StorageItem[] | null> {
  const items: StorageItem[] = [];
  let offset = 0;

  // eslint-disable-next-line no-constant-condition
  while (true) {
    const { data, error } = await supabase.storage
      .from(bucket)
      .list(prefix, { limit: STORAGE_LIST_LIMIT, offset });

    if (error) return null;
    if (!data || data.length === 0) break;

    items.push(
      ...data.map((d) => ({
        id: d.id ?? null,
        name: d.name,
        created_at: (d as unknown as Record<string, unknown>).created_at as string | null,
      }))
    );

    if (data.length < STORAGE_LIST_LIMIT) break;
    offset += data.length;
  }

  return items;
}

/**
 * Given an array of storage key paths, return a Set of those that have a
 * matching EvidenceAttachment record in the database.
 */
async function getExistingStorageKeys(
  keys: string[]
): Promise<Set<string>> {
  if (keys.length === 0) return new Set();

  const rows = await prisma.evidenceAttachment.findMany({
    where: { storageKey: { in: keys } },
    select: { storageKey: true },
  });

  return new Set(rows.map((r) => r.storageKey));
}
