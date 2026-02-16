-- Migration: Add CronExecutionLog table and narrative_feedback column
-- Run this against the Supabase database

-- 1. Add narrative_feedback column to reports table
ALTER TABLE reports ADD COLUMN IF NOT EXISTS narrative_feedback TEXT;

-- 2. Create cron_execution_logs table
CREATE TABLE IF NOT EXISTS cron_execution_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_name TEXT NOT NULL,
  started_at TIMESTAMPTZ NOT NULL,
  duration_ms INTEGER NOT NULL,
  status TEXT NOT NULL,
  result JSONB,
  error_message TEXT
);

-- 3. Create index for efficient querying by job name and time
CREATE INDEX IF NOT EXISTS cron_logs_job_time_idx
  ON cron_execution_logs (job_name, started_at DESC);
