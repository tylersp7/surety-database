-- Pre-computed principal report summaries
-- Replaces on-the-fly aggregation in search results for O(1) lookups at scale.
--
-- Refresh strategy: call REFRESH MATERIALIZED VIEW CONCURRENTLY after
-- report publish, amend, or retract events.

CREATE MATERIALIZED VIEW IF NOT EXISTS principal_report_summaries AS
SELECT
  r.principal_id,
  COUNT(*)::int                                          AS total_reports,
  COUNT(*) FILTER (WHERE r.event_type = 'paid_claim')::int        AS paid_claim_count,
  COUNT(*) FILTER (WHERE r.event_type = 'formal_default_takeover')::int AS default_count,
  MAX(r.event_date)                                       AS most_recent_event_date
FROM reports r
WHERE r.status IN ('published', 'amended')
  AND r.event_date >= NOW() - INTERVAL '7 years'
GROUP BY r.principal_id;

-- Unique index required for CONCURRENTLY refresh
CREATE UNIQUE INDEX IF NOT EXISTS principal_report_summaries_pid_idx
  ON principal_report_summaries (principal_id);

-- Helper function to refresh the materialized view (call from app code or cron)
CREATE OR REPLACE FUNCTION refresh_principal_report_summaries()
RETURNS void AS $$
BEGIN
  REFRESH MATERIALIZED VIEW CONCURRENTLY principal_report_summaries;
END;
$$ LANGUAGE plpgsql;
