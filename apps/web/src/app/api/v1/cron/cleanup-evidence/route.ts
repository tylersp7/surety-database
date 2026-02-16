import { prisma } from "@/lib/db";
import { getSupabase } from "@/lib/supabase";
import { withCronLogging } from "@/lib/cron";

const ORPHAN_AGE_HOURS = 24;
const MAX_DELETIONS_PER_RUN = 200;
const STORAGE_LIST_LIMIT = 100;
const BUCKET_NAME = "evidence";
const ROOT_PREFIX = "evidence";

/**
 * GET /api/v1/cron/cleanup-evidence -- Delete orphaned evidence files from
 * Supabase Storage.
 *
 * An orphan is a file that was uploaded but never confirmed with a matching
 * EvidenceAttachment DB record. Runs daily at 03:00 UTC.
 */
export const GET = withCronLogging("cleanup-evidence", async (_req, log) => {
  const cutoff = new Date(Date.now() - ORPHAN_AGE_HOURS * 60 * 60 * 1000);

  let scannedFolders = 0;
  let scannedFiles = 0;
  let orphansDeleted = 0;
  let errors = 0;

  const supabase = getSupabase();

  // Step 1: List org-level folders under the root prefix.
  const orgFolders = await listAllItems(supabase, BUCKET_NAME, ROOT_PREFIX);

  if (orgFolders === null) {
    throw new Error("Failed to list org folders from Supabase Storage");
  }

  const orgFolderNames = orgFolders
    .filter((item) => item.id === null)
    .map((item) => item.name);

  for (const orgFolder of orgFolderNames) {
    scannedFolders++;
    const orgPath = `${ROOT_PREFIX}/${orgFolder}`;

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

      const files = await listAllItems(supabase, BUCKET_NAME, reportPath);
      if (files === null) {
        log.warn("Failed to list files in report folder", { reportPath });
        errors++;
        continue;
      }

      const actualFiles = files.filter((f) => f.id !== null);
      if (actualFiles.length === 0) continue;

      const oldFiles = actualFiles.filter((f) => {
        const created = f.created_at ? new Date(f.created_at) : null;
        return created !== null && created < cutoff;
      });

      if (oldFiles.length === 0) continue;
      scannedFiles += oldFiles.length;

      const storageKeys = oldFiles.map((f) => `${reportPath}/${f.name}`);
      const existingKeys = await getExistingStorageKeys(storageKeys);
      const orphanKeys = storageKeys.filter(
        (key) => !existingKeys.has(key)
      );

      if (orphanKeys.length === 0) continue;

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
      }
    }

    if (orphansDeleted >= MAX_DELETIONS_PER_RUN) break;
  }

  if (orphansDeleted > 0) {
    await prisma.auditLog
      .create({
        data: {
          action: "download_evidence",
          metadata: {
            operation: "cleanup_orphans",
            orphansDeleted,
            scannedFiles,
            scannedFolders,
          },
        },
      })
      .catch((err) => {
        log.warn("Failed to write cleanup audit entry", {
          error: String(err),
        });
      });
  }

  return { scannedFolders, scannedFiles, orphansDeleted, errors };
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

interface StorageItem {
  id: string | null;
  name: string;
  created_at: string | null;
}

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
        created_at: (d as unknown as Record<string, unknown>).created_at as
          | string
          | null,
      }))
    );

    if (data.length < STORAGE_LIST_LIMIT) break;
    offset += data.length;
  }

  return items;
}

async function getExistingStorageKeys(keys: string[]): Promise<Set<string>> {
  if (keys.length === 0) return new Set();

  const rows = await prisma.evidenceAttachment.findMany({
    where: { storageKey: { in: keys } },
    select: { storageKey: true },
  });

  return new Set(rows.map((r) => r.storageKey));
}
