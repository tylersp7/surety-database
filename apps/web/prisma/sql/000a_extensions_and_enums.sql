-- Part 1/5: Extensions & Enums
-- Run in Supabase SQL Editor

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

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
