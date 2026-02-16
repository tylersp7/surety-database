-- ============================================================
-- Supabase Storage Bucket Policies
-- Surety Bond Default Reporting System
--
-- Two private buckets:
--   1. evidence   — PDFs, images, documents attached to reports
--   2. audit-logs — WORM (Write Once Read Many) audit entries
--
-- All access is server-side only via Supabase service_role key.
-- Browser clients never interact with storage directly; the API
-- generates signed URLs for downloads and presigned URLs for uploads.
--
-- Run this in the Supabase SQL Editor before first production deploy.
-- Safe to re-run (idempotent via ON CONFLICT and DROP POLICY IF EXISTS).
-- ============================================================


-- ============================================================
-- 1. Create private buckets (idempotent)
-- ============================================================

-- Evidence bucket: stores report attachments (PDFs, images, Word docs)
-- 10 MB per-file limit to prevent abuse while allowing scanned documents
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'evidence',
  'evidence',
  false,
  10485760,  -- 10 MB
  ARRAY[
    'application/pdf',
    'image/jpeg',
    'image/png',
    'image/gif',
    'image/webp',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ]::text[]
)
ON CONFLICT (id) DO UPDATE SET
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Audit-logs bucket: stores WORM audit entries as JSON files
-- 1 MB per-file limit (individual JSON entries are small, typically < 5 KB)
-- Path convention: {YYYY}/{MM}/{DD}/{orgId}/{uuid}.json
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'audit-logs',
  'audit-logs',
  false,
  1048576,  -- 1 MB
  ARRAY['application/json']::text[]
)
ON CONFLICT (id) DO UPDATE SET
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;


-- ============================================================
-- 2. RLS policies for the `evidence` bucket
--
-- Design: Only the service_role can interact with evidence files.
-- Application code (API route handlers) uses the service_role key to:
--   - Upload files via presigned URLs
--   - Generate signed download URLs
--   - Delete orphaned files (cleanup cron)
--
-- No anon or authenticated user policies exist, so browser clients
-- cannot access storage directly — all access flows through the API.
-- ============================================================

-- Enable RLS on storage.objects (may already be enabled by Supabase)
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;

-- Drop existing policies to make this script idempotent
DROP POLICY IF EXISTS "evidence_service_role_insert" ON storage.objects;
DROP POLICY IF EXISTS "evidence_service_role_select" ON storage.objects;
DROP POLICY IF EXISTS "evidence_service_role_update" ON storage.objects;
DROP POLICY IF EXISTS "evidence_service_role_delete" ON storage.objects;

-- INSERT: Only service_role can upload evidence files.
-- Uploads go through POST /reports/:id/evidence/upload-url which
-- generates a presigned URL using the service_role client.
CREATE POLICY "evidence_service_role_insert" ON storage.objects
  FOR INSERT
  TO service_role
  WITH CHECK (bucket_id = 'evidence');

-- SELECT: Only service_role can read/list evidence files.
-- Downloads go through GET /reports/:id/evidence/:id/download-url
-- which generates a time-limited signed URL.
CREATE POLICY "evidence_service_role_select" ON storage.objects
  FOR SELECT
  TO service_role
  USING (bucket_id = 'evidence');

-- UPDATE: Only service_role can update evidence file metadata.
-- Used for metadata updates if needed (e.g., scan status tagging).
CREATE POLICY "evidence_service_role_update" ON storage.objects
  FOR UPDATE
  TO service_role
  USING (bucket_id = 'evidence')
  WITH CHECK (bucket_id = 'evidence');

-- DELETE: Only service_role can delete evidence files.
-- Used by the orphan cleanup process (item #29 in roadmap) to remove
-- files that were uploaded but never confirmed within 24 hours.
CREATE POLICY "evidence_service_role_delete" ON storage.objects
  FOR DELETE
  TO service_role
  USING (bucket_id = 'evidence');


-- ============================================================
-- 3. RLS policies for the `audit-logs` bucket
--
-- WORM (Write Once Read Many) design:
--   - INSERT: service_role only (audit log mirroring from lib/audit.ts)
--   - SELECT: service_role only (compliance audits, legal discovery)
--   - UPDATE: DENIED for all roles (entries are immutable once written)
--   - DELETE: DENIED for all roles (entries must never be destroyed)
--
-- The WORM property is enforced by the ABSENCE of UPDATE and DELETE
-- policies. With RLS enabled and no permissive policy, Postgres
-- denies the operation by default. This means:
--   - Even service_role cannot modify or delete audit log files
--   - Database superuser can still bypass RLS (unavoidable at DB level)
--   - For true tamper-evidence, consider Supabase's object-level
--     retention policies or S3 Object Lock in a future migration
--
-- Each audit entry is written to a unique path:
--   {YYYY}/{MM}/{DD}/{orgId}/{uuid}.json
-- This guarantees no overwrites (each entry gets its own file).
-- ============================================================

-- Drop existing policies to make this script idempotent
DROP POLICY IF EXISTS "audit_logs_service_role_insert" ON storage.objects;
DROP POLICY IF EXISTS "audit_logs_service_role_select" ON storage.objects;
DROP POLICY IF EXISTS "audit_logs_deny_update" ON storage.objects;
DROP POLICY IF EXISTS "audit_logs_deny_delete" ON storage.objects;

-- INSERT: Only service_role can write audit log entries.
-- Called by mirrorToStorage() in lib/audit.ts after each Postgres
-- audit log write succeeds. Fire-and-forget with error logging.
CREATE POLICY "audit_logs_service_role_insert" ON storage.objects
  FOR INSERT
  TO service_role
  WITH CHECK (bucket_id = 'audit-logs');

-- SELECT: Only service_role can read audit log entries.
-- Used for compliance audits, legal discovery, and incident response.
-- Access is programmatic only — no browser-facing read path exists.
CREATE POLICY "audit_logs_service_role_select" ON storage.objects
  FOR SELECT
  TO service_role
  USING (bucket_id = 'audit-logs');

-- NOTE ON WORM ENFORCEMENT:
--
-- No UPDATE or DELETE policies are created for the audit-logs bucket.
-- With RLS enabled on storage.objects, any UPDATE or DELETE attempt
-- against rows where bucket_id = 'audit-logs' will be denied because
-- no permissive policy matches.
--
-- This is the PostgreSQL RLS default-deny behavior:
--   "If no policy exists for a given operation, the operation is denied."
--   — https://www.postgresql.org/docs/current/ddl-rowsecurity.html
--
-- Verification query (should return 0 rows for UPDATE/DELETE):
--   SELECT policyname, cmd FROM pg_policies
--   WHERE tablename = 'objects' AND schemaname = 'storage'
--     AND policyname LIKE 'audit_logs%';


-- ============================================================
-- 4. Verification queries (optional — run manually to confirm)
-- ============================================================

-- List all storage policies to verify correct setup:
-- SELECT schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
-- FROM pg_policies
-- WHERE schemaname = 'storage' AND tablename = 'objects'
-- ORDER BY policyname;

-- Verify buckets were created:
-- SELECT id, name, public, file_size_limit, allowed_mime_types
-- FROM storage.buckets
-- WHERE id IN ('evidence', 'audit-logs');

-- Test WORM: this should FAIL with permission denied:
-- DELETE FROM storage.objects WHERE bucket_id = 'audit-logs';
