-- ============================================================
-- RLS Helper Functions
-- These read session variables set per-request by the API.
-- ============================================================

CREATE OR REPLACE FUNCTION app_user_id() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('app.user_id', true), '')::uuid;
$$;

CREATE OR REPLACE FUNCTION app_org_id() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('app.org_id', true), '')::uuid;
$$;

CREATE OR REPLACE FUNCTION app_org_verified() RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT coalesce(nullif(current_setting('app.org_verified', true), ''), 'false')::boolean;
$$;

CREATE OR REPLACE FUNCTION app_user_role() RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT coalesce(nullif(current_setting('app.user_role', true), ''), '');
$$;

-- ============================================================
-- Enable RLS on all tables
-- ============================================================

ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE principals ENABLE ROW LEVEL SECURITY;
ALTER TABLE principal_identifiers ENABLE ROW LEVEL SECURITY;
ALTER TABLE principal_aliases ENABLE ROW LEVEL SECURITY;
ALTER TABLE reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE report_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE evidence_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE disputes ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

-- ============================================================
-- Organizations: read/update only your own org
-- ============================================================

CREATE POLICY org_read_own ON organizations
  FOR SELECT USING (id = app_org_id());

CREATE POLICY org_update_own ON organizations
  FOR UPDATE USING (id = app_org_id())
  WITH CHECK (id = app_org_id());

-- ============================================================
-- Users: read own org; only org_admin can modify
-- ============================================================

CREATE POLICY users_read_org ON users
  FOR SELECT USING (org_id = app_org_id());

CREATE POLICY users_update_org_admin ON users
  FOR UPDATE USING (
    org_id = app_org_id() AND app_user_role() = 'org_admin'
  )
  WITH CHECK (
    org_id = app_org_id() AND app_user_role() = 'org_admin'
  );

CREATE POLICY users_insert_org_admin ON users
  FOR INSERT WITH CHECK (
    org_id = app_org_id() AND app_user_role() = 'org_admin'
  );

-- ============================================================
-- Reports: reporting org sees all statuses; other verified orgs see published/amended only
-- ============================================================

CREATE POLICY reports_read_reporting_org_all_status ON reports
  FOR SELECT USING (
    app_org_verified()
    AND reporting_org_id = app_org_id()
  );

CREATE POLICY reports_read_verified_published ON reports
  FOR SELECT USING (
    app_org_verified()
    AND status IN ('published', 'amended')
  );

CREATE POLICY reports_write_reporting_org_only ON reports
  FOR INSERT WITH CHECK (
    app_org_verified()
    AND reporting_org_id = app_org_id()
    AND app_user_role() IN ('reporter', 'compliance', 'org_admin')
  );

CREATE POLICY reports_update_reporting_org_only ON reports
  FOR UPDATE USING (
    app_org_verified()
    AND reporting_org_id = app_org_id()
    AND app_user_role() IN ('reporter', 'compliance', 'org_admin')
  )
  WITH CHECK (
    reporting_org_id = app_org_id()
  );

-- ============================================================
-- Report versions: inherit report visibility
-- ============================================================

CREATE POLICY versions_read_by_report_access ON report_versions
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM reports r
      WHERE r.id = report_versions.report_id
        AND (
          (r.reporting_org_id = app_org_id())
          OR (app_org_verified() AND r.status IN ('published', 'amended'))
        )
    )
  );

CREATE POLICY versions_write_reporting_org_only ON report_versions
  FOR INSERT WITH CHECK (
    EXISTS (
      SELECT 1 FROM reports r
      WHERE r.id = report_versions.report_id
        AND r.reporting_org_id = app_org_id()
    )
  );

-- ============================================================
-- Evidence attachments: inherit report visibility
-- ============================================================

CREATE POLICY evidence_read_by_report_access ON evidence_attachments
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM reports r
      WHERE r.id = evidence_attachments.report_id
        AND (
          (r.reporting_org_id = app_org_id())
          OR (app_org_verified() AND r.status IN ('published', 'amended'))
        )
    )
  );

CREATE POLICY evidence_write_reporting_org_only ON evidence_attachments
  FOR INSERT WITH CHECK (
    EXISTS (
      SELECT 1 FROM reports r
      WHERE r.id = evidence_attachments.report_id
        AND r.reporting_org_id = app_org_id()
    )
  );

-- ============================================================
-- Principals: all verified orgs can read
-- ============================================================

CREATE POLICY principals_read_verified ON principals
  FOR SELECT USING (app_org_verified());

CREATE POLICY principal_ids_read_verified ON principal_identifiers
  FOR SELECT USING (app_org_verified());

CREATE POLICY principal_aliases_read_verified ON principal_aliases
  FOR SELECT USING (app_org_verified());

-- ============================================================
-- Audit logs: org sees only its own; only org_admin/compliance
-- ============================================================

CREATE POLICY audit_read_own_org ON audit_logs
  FOR SELECT USING (
    org_id = app_org_id()
    AND app_user_role() IN ('org_admin', 'compliance')
  );

CREATE POLICY audit_insert_any_verified ON audit_logs
  FOR INSERT WITH CHECK (app_org_verified());

-- ============================================================
-- Disputes: compliance sees disputes for their org's reports
-- ============================================================

CREATE POLICY disputes_read_reporting_org ON disputes
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM reports r
      WHERE r.id = disputes.report_id
        AND r.reporting_org_id = app_org_id()
    )
    AND app_user_role() IN ('org_admin', 'compliance')
  );
