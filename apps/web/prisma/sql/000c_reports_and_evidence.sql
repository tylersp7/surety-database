-- Part 3/5: Reports, Versions, Evidence, Disputes
-- Run in Supabase SQL Editor AFTER Part 2

CREATE TABLE "reports" (
  "id"                       UUID           NOT NULL DEFAULT gen_random_uuid(),
  "principal_id"             UUID           NOT NULL,
  "reporting_org_id"         UUID           NOT NULL,
  "bond_type"                "BondType"     NOT NULL,
  "event_type"               "EventType"    NOT NULL,
  "jurisdiction_state"       TEXT           NOT NULL,
  "event_date"               DATE           NOT NULL,
  "bond_amount_cents"        BIGINT,
  "claim_paid_cents"         BIGINT,
  "outstanding_balance_cents" BIGINT,
  "narrative_summary"        TEXT,
  "bond_number"              TEXT,
  "internal_claim_id"        TEXT,
  "status"                   "ReportStatus" NOT NULL DEFAULT 'draft',
  "submitted_by"             UUID,
  "approved_by"              UUID,
  "published_at"             TIMESTAMPTZ,
  "retracted_at"             TIMESTAMPTZ,
  "attested_at"              TIMESTAMPTZ,
  "created_at"               TIMESTAMPTZ    NOT NULL DEFAULT now(),
  "updated_at"               TIMESTAMPTZ    NOT NULL DEFAULT now(),

  CONSTRAINT "reports_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "reports_principal_id_fkey" FOREIGN KEY ("principal_id") REFERENCES "principals"("id") ON DELETE RESTRICT,
  CONSTRAINT "reports_reporting_org_id_fkey" FOREIGN KEY ("reporting_org_id") REFERENCES "organizations"("id") ON DELETE RESTRICT,
  CONSTRAINT "reports_submitted_by_fkey" FOREIGN KEY ("submitted_by") REFERENCES "users"("id") ON DELETE SET NULL,
  CONSTRAINT "reports_approved_by_fkey" FOREIGN KEY ("approved_by") REFERENCES "users"("id") ON DELETE SET NULL
);

CREATE INDEX "reports_principal_idx" ON "reports" ("principal_id");
CREATE INDEX "reports_reporting_org_idx" ON "reports" ("reporting_org_id");
CREATE INDEX "reports_status_idx" ON "reports" ("status");
CREATE INDEX "reports_event_date_idx" ON "reports" ("event_date");

CREATE TABLE "report_versions" (
  "id"             UUID        NOT NULL DEFAULT gen_random_uuid(),
  "report_id"      UUID        NOT NULL,
  "version_num"    INTEGER     NOT NULL,
  "changed_by"     UUID,
  "change_summary" TEXT,
  "snapshot_json"  JSONB       NOT NULL,
  "created_at"     TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT "report_versions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "report_versions_report_id_fkey" FOREIGN KEY ("report_id") REFERENCES "reports"("id") ON DELETE CASCADE,
  CONSTRAINT "report_versions_changed_by_fkey" FOREIGN KEY ("changed_by") REFERENCES "users"("id") ON DELETE SET NULL,
  CONSTRAINT "report_versions_report_version_key" UNIQUE ("report_id", "version_num")
);

CREATE INDEX "report_versions_report_idx" ON "report_versions" ("report_id");

CREATE TABLE "evidence_attachments" (
  "id"          UUID                 NOT NULL DEFAULT gen_random_uuid(),
  "report_id"   UUID                 NOT NULL,
  "storage_key" TEXT                 NOT NULL,
  "filename"    TEXT                 NOT NULL,
  "mime_type"   TEXT,
  "sha256"      TEXT,
  "uploaded_by" UUID,
  "scan_status" "EvidenceScanStatus" NOT NULL DEFAULT 'pending',
  "uploaded_at" TIMESTAMPTZ          NOT NULL DEFAULT now(),

  CONSTRAINT "evidence_attachments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "evidence_attachments_report_id_fkey" FOREIGN KEY ("report_id") REFERENCES "reports"("id") ON DELETE CASCADE,
  CONSTRAINT "evidence_attachments_uploaded_by_fkey" FOREIGN KEY ("uploaded_by") REFERENCES "users"("id") ON DELETE SET NULL
);

CREATE INDEX "evidence_report_idx" ON "evidence_attachments" ("report_id");

CREATE TABLE "disputes" (
  "id"                        UUID            NOT NULL DEFAULT gen_random_uuid(),
  "report_id"                 UUID,
  "principal_id"              UUID,
  "submitter_name"            TEXT            NOT NULL,
  "submitter_email"           TEXT            NOT NULL,
  "relationship_to_principal" TEXT,
  "statement"                 TEXT            NOT NULL,
  "status"                    "DisputeStatus" NOT NULL DEFAULT 'open',
  "resolution_note"           TEXT,
  "created_at"                TIMESTAMPTZ     NOT NULL DEFAULT now(),
  "updated_at"                TIMESTAMPTZ     NOT NULL DEFAULT now(),

  CONSTRAINT "disputes_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "disputes_report_id_fkey" FOREIGN KEY ("report_id") REFERENCES "reports"("id") ON DELETE SET NULL,
  CONSTRAINT "disputes_principal_id_fkey" FOREIGN KEY ("principal_id") REFERENCES "principals"("id") ON DELETE SET NULL
);

CREATE INDEX "disputes_report_idx" ON "disputes" ("report_id");
CREATE INDEX "disputes_status_idx" ON "disputes" ("status");
