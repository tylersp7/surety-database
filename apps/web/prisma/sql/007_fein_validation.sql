-- 007: FEIN Validation Cache + Principal validation fields
-- Supports external FEIN validation and enrichment caching

-- Add fein_lookup to audit action enum
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'fein_lookup';

-- FEIN Validation Cache table
CREATE TABLE IF NOT EXISTS fein_validation_cache (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  fein          TEXT UNIQUE NOT NULL,
  is_valid      BOOLEAN NOT NULL,
  provider      TEXT NOT NULL,
  business_name TEXT,
  address       JSONB,
  officers      JSONB,
  metadata      JSONB,
  validated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at    TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS fein_cache_expires_idx ON fein_validation_cache (expires_at);

-- Add FEIN validation tracking columns to principals
ALTER TABLE principals ADD COLUMN IF NOT EXISTS fein_validated_at TIMESTAMPTZ;
ALTER TABLE principals ADD COLUMN IF NOT EXISTS fein_is_valid BOOLEAN;
ALTER TABLE principals ADD COLUMN IF NOT EXISTS fein_valid_provider TEXT;
