-- ============================================================
-- Surety Database — Complete Schema
-- Run in Supabase SQL Editor (Dashboard > SQL Editor)
-- This creates ALL tables, enums, indexes, extensions, and views
-- ============================================================

-- ─── Extensions ─────────────────────────────────────────
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- ─── Enums ──────────────────────────────────────────────

CREATE TYPE "OrgType" AS ENUM ('carrier', 'agency');

CREATE TYPE "OrgVerificationStatus" AS ENUM ('pending', 'verified', 'rejected', 'suspended');

CREATE TYPE "UserRole" AS ENUM ('org_admin', 'reporter', 'underwriter', 'compliance', 'api_client');

CREATE TYPE "PrincipalType" AS ENUM ('business', 'individual');

CREATE TYPE "BondType" AS ENUM (
  'contract_performance', 'contract_payment', 'contract_bid',
  'commercial_license_permit', 'commercial_maintenance_warranty', 'commercial_supply'
);

CREATE TYPE "EventType" AS ENUM (
  'paid_claim', 'formal_default_takeover', 'cancellation_for_cause', 'unreimbursed_loss'
);

CREATE TYPE "ReportStatus" AS ENUM ('draft', 'pending_approval', 'published', 'amended', 'retracted');

CREATE TYPE "DisputeStatus" AS ENUM ('open', 'under_review', 'resolved', 'rejected');

CREATE TYPE "SubscriptionStatus" AS ENUM ('trialing', 'active', 'past_due', 'canceled', 'unpaid');

CREATE TYPE "SubscriptionPlan" AS ENUM ('starter', 'professional', 'enterprise');

CREATE TYPE "OnboardingStep" AS ENUM ('org_created', 'verification_requested', 'plan_selected', 'active');

CREATE TYPE "EvidenceScanStatus" AS ENUM ('pending', 'clean', 'quarantined');

CREATE TYPE "AuditAction" AS ENUM (
  'search', 'view_principal', 'view_report', 'create_report', 'update_report',
  'submit_for_approval', 'approve_report', 'retract_report', 'export',
  'create_dispute', 'update_dispute', 'download_evidence',
  'login', 'logout', 'match_feedback', 'payment_failed', 'verify_org'
);

-- ─── Tables ─────────────────────────────────────────────

-- Organizations
CREATE TABLE "organizations" (
  "id"                    UUID         NOT NULL DEFAULT gen_random_uuid(),
  "org_type"              "OrgType"    NOT NULL,
  "legal_name"            TEXT         NOT NULL,
  "dba_name"              TEXT,
  "address1"              TEXT,
  "address2"              TEXT,
  "city"                  TEXT,
  "state"                 TEXT,
  "zip"                   TEXT,
  "verification_status"   "OrgVerificationStatus" NOT NULL DEFAULT 'pending',
  "verification_notes"    TEXT,
  "naic_code"             TEXT,
  "npn"                   TEXT,
  "stripe_customer_id"    TEXT         UNIQUE,
  "stripe_subscription_id" TEXT        UNIQUE,
  "subscription_status"   "SubscriptionStatus",
  "subscription_plan"     "SubscriptionPlan",
  "trial_ends_at"         TIMESTAMPTZ,
  "onboarding_step"       "OnboardingStep" NOT NULL DEFAULT 'org_created',
  "created_at"            TIMESTAMPTZ  NOT NULL DEFAULT now(),
  "updated_at"            TIMESTAMPTZ  NOT NULL DEFAULT now(),

  CONSTRAINT "organizations_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "organizations_status_idx" ON "organizations" ("verification_status");

-- Users
CREATE TABLE "users" (
  "id"           UUID       NOT NULL DEFAULT gen_random_uuid(),
  "org_id"       UUID       NOT NULL,
  "auth_subject" TEXT       NOT NULL UNIQUE,
  "email"        TEXT       NOT NULL,
  "full_name"    TEXT,
  "role"         "UserRole" NOT NULL,
  "is_active"    BOOLEAN    NOT NULL DEFAULT true,
  "mfa_enforced" BOOLEAN    NOT NULL DEFAULT true,
  "created_at"   TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updated_at"   TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT "users_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "users_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE RESTRICT
);

CREATE INDEX "users_org_idx" ON "users" ("org_id");

-- Principals
CREATE TABLE "principals" (
  "id"              UUID            NOT NULL DEFAULT gen_random_uuid(),
  "principal_type"  "PrincipalType" NOT NULL,
  "canonical_name"  TEXT            NOT NULL,
  "name_normalized" TEXT            NOT NULL,
  "state"           TEXT,
  "created_at"      TIMESTAMPTZ     NOT NULL DEFAULT now(),
  "updated_at"      TIMESTAMPTZ     NOT NULL DEFAULT now(),

  CONSTRAINT "principals_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "principals_state_idx" ON "principals" ("state");

-- Principal Identifiers
CREATE TABLE "principal_identifiers" (
  "id"           UUID        NOT NULL DEFAULT gen_random_uuid(),
  "principal_id" UUID        NOT NULL,
  "id_type"      TEXT        NOT NULL,
  "id_value"     TEXT        NOT NULL,
  "id_state"     TEXT,
  "created_at"   TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT "principal_identifiers_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "principal_identifiers_principal_id_fkey" FOREIGN KEY ("principal_id") REFERENCES "principals"("id") ON DELETE CASCADE
);

CREATE INDEX "principal_identifiers_lookup_idx" ON "principal_identifiers" ("id_type", "id_value", "id_state");

-- Principal Aliases
CREATE TABLE "principal_aliases" (
  "id"               UUID        NOT NULL DEFAULT gen_random_uuid(),
  "principal_id"     UUID        NOT NULL,
  "alias"            TEXT        NOT NULL,
  "alias_normalized" TEXT        NOT NULL,
  "created_at"       TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT "principal_aliases_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "principal_aliases_principal_id_fkey" FOREIGN KEY ("principal_id") REFERENCES "principals"("id") ON DELETE CASCADE
);

-- Reports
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

-- Report Versions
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

-- Evidence Attachments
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

-- Disputes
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

-- Audit Logs
CREATE TABLE "audit_logs" (
  "id"         UUID          NOT NULL DEFAULT gen_random_uuid(),
  "org_id"     UUID,
  "user_id"    UUID,
  "action"     "AuditAction" NOT NULL,
  "metadata"   JSONB,
  "ip"         TEXT,
  "user_agent" TEXT,
  "created_at" TIMESTAMPTZ   NOT NULL DEFAULT now(),

  CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "audit_logs_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE SET NULL,
  CONSTRAINT "audit_logs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL
);

CREATE INDEX "audit_logs_org_time_idx" ON "audit_logs" ("org_id", "created_at" DESC);
CREATE INDEX "audit_logs_action_time_idx" ON "audit_logs" ("action", "created_at" DESC);

-- Webhook Outbox
CREATE TABLE "webhook_outbox" (
  "id"           UUID        NOT NULL DEFAULT gen_random_uuid(),
  "event_type"   TEXT        NOT NULL,
  "payload"      JSONB       NOT NULL,
  "webhook_url"  TEXT        NOT NULL,
  "attempts"     INTEGER     NOT NULL DEFAULT 0,
  "max_attempts" INTEGER     NOT NULL DEFAULT 3,
  "status"       TEXT        NOT NULL DEFAULT 'pending',
  "last_error"   TEXT,
  "next_retry_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "created_at"   TIMESTAMPTZ NOT NULL DEFAULT now(),
  "sent_at"      TIMESTAMPTZ,

  CONSTRAINT "webhook_outbox_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "webhook_outbox_status_retry_idx" ON "webhook_outbox" ("status", "next_retry_at");

-- Principal Match Feedback
CREATE TABLE "principal_match_feedback" (
  "id"           UUID        NOT NULL DEFAULT gen_random_uuid(),
  "principal_id" UUID        NOT NULL,
  "search_query" TEXT        NOT NULL,
  "match_tier"   TEXT        NOT NULL,
  "match_score"  DOUBLE PRECISION NOT NULL,
  "confirmed"    BOOLEAN     NOT NULL,
  "user_id"      UUID        NOT NULL,
  "org_id"       UUID        NOT NULL,
  "created_at"   TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT "principal_match_feedback_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "principal_match_feedback_principal_id_fkey" FOREIGN KEY ("principal_id") REFERENCES "principals"("id") ON DELETE RESTRICT,
  CONSTRAINT "principal_match_feedback_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT,
  CONSTRAINT "principal_match_feedback_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE RESTRICT
);

CREATE INDEX "principal_match_feedback_principal_id_idx" ON "principal_match_feedback" ("principal_id");
CREATE INDEX "principal_match_feedback_confirmed_idx" ON "principal_match_feedback" ("confirmed");

-- ─── GIN Trigram Indexes (for fuzzy name search) ─────────

CREATE INDEX "principals_name_trgm_idx"
  ON "principals" USING gin ("name_normalized" gin_trgm_ops);

CREATE INDEX "principal_aliases_trgm_idx"
  ON "principal_aliases" USING gin ("alias_normalized" gin_trgm_ops);

-- ─── Materialized View ──────────────────────────────────

CREATE MATERIALIZED VIEW IF NOT EXISTS principal_report_summaries AS
SELECT
  r.principal_id,
  COUNT(*)::int                                                    AS total_reports,
  COUNT(*) FILTER (WHERE r.event_type = 'paid_claim')::int         AS paid_claim_count,
  COUNT(*) FILTER (WHERE r.event_type = 'formal_default_takeover')::int AS default_count,
  MAX(r.event_date)                                                AS most_recent_event_date
FROM reports r
WHERE r.status IN ('published', 'amended')
  AND r.event_date >= NOW() - INTERVAL '7 years'
GROUP BY r.principal_id;

CREATE UNIQUE INDEX IF NOT EXISTS principal_report_summaries_pid_idx
  ON principal_report_summaries (principal_id);

CREATE OR REPLACE FUNCTION refresh_principal_report_summaries()
RETURNS void AS $$
BEGIN
  REFRESH MATERIALIZED VIEW CONCURRENTLY principal_report_summaries;
END;
$$ LANGUAGE plpgsql;
