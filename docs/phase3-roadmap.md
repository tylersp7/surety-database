# Phase 3: Polish, Missing Features, & Operational Readiness

**Status:** Complete (Item 4 SQL generated, needs paste into Supabase SQL Editor)
**Created:** 2025-02-12
**Context:** Follow-up to Phase 2 (frontend integration, admin dashboard, infrastructure)

---

## High Value, Low Effort

### 1. Admin Sub-Navigation
**Status:** Complete
**Effort:** Tiny

Added horizontal tab nav (Dashboard / Verifications / Duplicates) to admin layout with active state highlighting.

### 2. Sonner Toaster Mount
**Status:** Complete (already existed)
**Effort:** Tiny

`<Toaster />` from sonner was already mounted in root layout (`app/layout.tsx:37`).

### 3. CRON_SECRET + Env Documentation
**Status:** Complete
**Effort:** Tiny

Added `CRON_SECRET` to `.env.example` and `turbo.json` globalEnv. Also removed stale `DIRECT_URL` (not supported in Prisma 7).

---

## Medium Effort

### 4. Prisma Migration for New Schema
**Status:** Ready to Apply
**Effort:** Small

SQL generated at `prisma/sql/004_phase2_schema_changes.sql`. Changes:
- `OnboardingStep` enum (org_created, verification_requested, plan_selected, active)
- `organizations.onboarding_step` column (default: org_created)
- `AuditAction.verify_org` enum value
- `webhook_outbox` table with status/retry index

**To apply:** Paste contents of `004_phase2_schema_changes.sql` into Supabase SQL Editor.
(Direct DB connection not reachable from local machine — network restriction.)

### 5. Report Retract Route
**Status:** Complete
**Effort:** Small

Route already existed from Phase 1 with proper status transition, `retractedAt`, and audit logging. Added missing `refreshReportSummaries()` call (was wired into submit/approve/PATCH but missed for retract).

### 6. Admin Search Analytics Page
**Status:** Complete
**Effort:** Medium

Built `GET /api/v1/admin/search-analytics` endpoint + `/app/admin/analytics` page with:
- Confirmation/rejection rates by match tier (table with color-coded rates)
- Top 10 most-rejected search queries (table)
- Daily feedback volume for last 30 days (stacked bar chart, green=confirmed, red=rejected)
- Summary cards (total feedback count + overall confirm rate)
- Added "Analytics" tab to admin sub-navigation

---

## Discovered During Implementation

### 7. Replace window.confirm() with AlertDialog
**Status:** Complete
**Effort:** Tiny

Replaced `window.confirm()` in admin verifications and duplicates pages with shadcn `AlertDialog` for styled, consistent confirmation dialogs. Approve/reject/merge actions now show proper modal confirmations.

### 8. Admin Page Pagination
**Status:** Deferred
**Effort:** Small

Verifications and duplicates pages load all results at once. As data grows, these need cursor-based pagination. The pending orgs API already returns `total` — add `page`/`limit` params and paginated navigation. Deferred: pending verifications will naturally be a small set, and duplicates already accepts a `limit` param.

---

## Completed

- [x] 1. Admin Sub-Navigation — horizontal tab nav in admin layout
- [x] 2. Sonner Toaster Mount — already existed in root layout
- [x] 3. CRON_SECRET + Env Documentation — added to .env.example + turbo.json
- [x] 5. Report Retract Route — added missing refreshReportSummaries() call
- [x] 6. Admin Search Analytics — API endpoint + admin page with tier rates, top rejections, daily volume
- [x] 7. AlertDialog replacement — verifications + duplicates pages use proper modals
