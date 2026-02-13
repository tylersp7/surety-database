-- Part 4/5: Audit Logs, Webhook Outbox, Match Feedback
-- Run in Supabase SQL Editor AFTER Part 3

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
