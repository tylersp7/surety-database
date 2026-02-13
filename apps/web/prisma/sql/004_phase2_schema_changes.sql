-- Phase 2 Schema Changes
-- Run in Supabase SQL Editor (Dashboard > SQL Editor)
-- These changes add: OnboardingStep enum, onboarding_step column, WebhookOutbox table, verify_org audit action

-- 1. OnboardingStep enum
DO $$ BEGIN
  CREATE TYPE "OnboardingStep" AS ENUM ('org_created', 'verification_requested', 'plan_selected', 'active');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- 2. Add onboarding_step column to organizations
ALTER TABLE "organizations"
  ADD COLUMN IF NOT EXISTS "onboarding_step" "OnboardingStep" NOT NULL DEFAULT 'org_created';

-- 3. Add verify_org to AuditAction enum
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'verify_org';

-- 4. WebhookOutbox table
CREATE TABLE IF NOT EXISTS "webhook_outbox" (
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

-- 5. Index for outbox processing query
CREATE INDEX IF NOT EXISTS "webhook_outbox_status_retry_idx"
  ON "webhook_outbox" ("status", "next_retry_at");
