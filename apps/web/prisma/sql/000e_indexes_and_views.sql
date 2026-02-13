-- Part 5/5: GIN Trigram Indexes + Materialized View
-- Run in Supabase SQL Editor AFTER Part 4

CREATE INDEX "principals_name_trgm_idx"
  ON "principals" USING gin ("name_normalized" gin_trgm_ops);

CREATE INDEX "principal_aliases_trgm_idx"
  ON "principal_aliases" USING gin ("alias_normalized" gin_trgm_ops);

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
