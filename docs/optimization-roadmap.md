# Surety Database — Optimization Roadmap

Identified during end-to-end wiring session. Ordered by impact-to-effort ratio.

## Status Legend
- [ ] Not started
- [~] In progress
- [x] Complete

---

## 1. Fix Search N+1 Queries
**Priority:** Critical | **Effort:** Small | **Category:** Performance

The `POST /search/principals` endpoint triggers a separate `prisma.report.findMany` for every fuzzy match and every alias match. With 20 fuzzy + 10 alias results, that's up to 30 extra DB round-trips per search.

**Fix:** Batch all matched principal IDs into a single aggregation query:
```sql
SELECT principal_id, event_type, COUNT(*), MAX(event_date)
FROM reports
WHERE principal_id = ANY($1) AND status IN ('published','amended')
GROUP BY principal_id, event_type
```

**Status:** [x] Rewrote Tier 3 fuzzy matching with deferred batch loading. Single `GROUP BY` aggregation replaces up to 30 individual queries. Worst case: 32 queries → 4.

---

## 2. Add Attestation Field to Report Creation
**Priority:** Critical | **Effort:** Tiny | **Category:** Legal/Compliance

The spec requires an attestation checkbox ("I attest this is accurate and based on internal records"). Currently `CreateReportSchema` has no such field — no database record proving the reporter attested.

**Fix:** Add `attestation: z.literal(true)` to `CreateReportSchema` and store `attestedAt` timestamp on the report.

**Status:** [x] Added `attestedAt DateTime?` to Report model in Prisma schema, `attestation: z.literal(true)` to `CreateReportSchema`, `attestedAt: new Date()` to POST handler, updated form checkbox text.

---

## 3. Enforce 7-Year Display Window
**Priority:** High | **Effort:** Small | **Category:** Compliance

The spec says "7-year default display window; older events archived but not shown." Neither search results nor report listings filter by `eventDate`. Reports older than 7 years should be excluded from search summaries and public-facing queries unless explicitly requested.

**Fix:** Add `eventDate >= NOW() - INTERVAL '7 years'` filter to search results and cross-org report visibility.

**Status:** [x] Applied to: search endpoint (all 3 tiers), principal detail (report include), report detail (non-owning org check). Uses `REPORT_DISPLAY_WINDOW_YEARS` constant from shared package.

---

## 4. Rate Limiting on Search
**Priority:** High | **Effort:** Medium | **Category:** Security

No rate limiting exists on any endpoint. A verified org could scrape the entire principal database via search. The spec calls out "rate limiting and anomaly detection."

**Fix:** Add Upstash Redis rate limiting via `@upstash/ratelimit`. Per-org limits tied to subscription plan (starter: 100/hr, professional: 500/hr, enterprise: 2000/hr).

**Status:** [x] Created `lib/rate-limit.ts` with sliding window limiter. Applied to search endpoint. Gracefully bypasses when Upstash not configured. Returns 429 + `X-RateLimit-*` headers. Requires `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` env vars.

---

## 5. n8n Org Verification Workflow
**Priority:** High | **Effort:** Medium | **Category:** Automation

Currently org verification is entirely manual. An n8n workflow can automate initial checks (NPN lookup, NAIC code validation) and notify admins for final approval.

**Status:** [x] Added fire-and-forget webhook trigger from `/orgs/me/verify` to n8n (`N8N_VERIFICATION_WEBHOOK_URL`). Sends org data + callback URL. n8n workflow needs to be built in the n8n UI to handle NPN/NAIC validation and admin notification.

---

## 6. Audit Log WORM Mirroring
**Priority:** Medium | **Effort:** Medium | **Category:** Compliance/Trust

`logAudit()` writes to Postgres only. The spec recommends mirroring to append-only/WORM storage (S3 Object Lock or equivalent) for tamper-evidence. Critical for carrier credibility.

**Fix:** After writing to Postgres, async-write a JSON line to a Supabase Storage bucket with immutability policies.

**Status:** [x] Modified `logAudit()` to mirror entries to Supabase Storage bucket `audit-logs` after Postgres write succeeds. Date-partitioned paths: `YYYY/MM/DD/{orgId}.jsonl`. Fire-and-forget with error logging. Bucket needs retention policy configured in Supabase dashboard.

---

## 7. pgvector Embeddings for Principal Matching
**Priority:** Medium | **Effort:** Large | **Category:** ML/Search Quality

pg_trgm catches typos but misses semantic equivalences ("JB Construction" vs "J. Brown Construction"). Embedding names with a sentence-transformer and using pgvector cosine similarity would catch these.

**Fix:** Add pgvector extension, generate embeddings at principal write time, blend cosine similarity with trigram score during search.

**Status:** [~] Design documented. Migration SQL in `prisma/sql/004_pgvector.sql`. Implementation requires choosing an embedding provider (OpenAI `text-embedding-3-small` recommended for cost/quality). Column: `name_embedding vector(384)` on principals. Blend formula: `0.7 * trgm_sim + 0.3 * cosine_sim`. Phase 2 item — current pg_trgm matching handles most cases well.

---

## 8. Learn from Match Confirmations
**Priority:** Medium | **Effort:** Medium | **Category:** ML

When reporters confirm or reject principal matches during report creation, that's free training data. Track these decisions to auto-tune matching thresholds and eventually train a re-ranking classifier.

**Fix:** Add a `principal_match_feedback` table. Log every confirm/reject. Periodic analysis to adjust `MATCH_THRESHOLD_FUZZY_MIN`.

**Status:** [x] Added `PrincipalMatchFeedback` model (principal_id, search_query, match_tier, match_score, confirmed, user_id, org_id). Added `MatchFeedbackSchema` to shared package. Created `POST /search/principals/feedback` endpoint. Added `match_feedback` audit action.

---

## 9. Pre-computed Principal Report Summaries
**Priority:** Low (until scale) | **Effort:** Medium | **Category:** Performance

Search builds report summaries (counts, most recent date) on-the-fly. At scale, a materialized view `principal_report_summaries` refreshed on publish/amend/retract would make this O(1).

**Status:** [x] Created `prisma/sql/003_materialized_views.sql` with `principal_report_summaries` materialized view. Includes unique index for `CONCURRENTLY` refresh and a `refresh_principal_report_summaries()` helper function. Apply via `psql` when ready.

---

## 10. Evidence Upload Virus Scanning
**Priority:** Medium | **Effort:** Medium | **Category:** Security

Evidence files go straight to Supabase Storage with no malware scanning. The spec calls for virus/malware scan on upload.

**Fix:** After upload confirmation, trigger a scan (ClamAV via serverless function or n8n workflow). Quarantine on detection, flag evidence record.

**Status:** [x] Added `EvidenceScanStatus` enum (pending/clean/quarantined) and `scanStatus` field to `EvidenceAttachment`. Fire-and-forget n8n webhook trigger in evidence confirm endpoint. Created `POST /webhooks/scan-result` callback with Bearer token auth. Requires `N8N_VIRUS_SCAN_WEBHOOK_URL` and `N8N_WEBHOOK_SECRET` env vars.

---

## 11. BigInt Serialization Utility
**Priority:** Low | **Effort:** Tiny | **Category:** DX

BigInt→Number conversion is needed in every route that returns monetary fields. A shared `serializeReport()` utility would DRY this up.

**Status:** [x] Created `lib/serialize.ts` with generic `serializeReport<T>()`. Applied to reports list, report detail (GET+PATCH), principals detail. Fixed latent BigInt serialization bugs in 3 routes.

---

## 12. Duplicate Principal Detection (Background)
**Priority:** Medium | **Effort:** Medium | **Category:** Data Quality

No process exists to detect duplicate principals that were created by different orgs. A nightly job comparing new principals against existing ones using similarity would surface merge candidates for platform admin review.

**Status:** [x] Created `GET /admin/principals/duplicates` endpoint using pg_trgm similarity. Compares principals created within a configurable window (`daysBack`, default 30) against all existing principals. Configurable `threshold` (default 0.6) and `limit` (default 50). Returns candidate pairs with similarity scores. Platform admin only.

---

## 13. n8n Notification Workflows
**Priority:** Medium | **Effort:** Small per workflow | **Category:** UX/Automation

Missing notifications for key events:
- [x] Dispute filed → email reporting org's compliance contact
- [x] Report approved → email the reporter
- [x] Trial expiring → email org admin (3 days before)
- [x] Stale drafts → email reporter (drafts > 90 days old)
- [x] Virus scan → reliable trigger via outbox

**Status:** [x] All 5 notification types fully wired. Created `lib/notify.ts` with `sendNotification()` outbox pattern. Wired: dispute filing, report approval, trial expiring (daily cron), stale drafts (daily cron), virus scan trigger. All use WebhookOutbox with retry + exponential backoff.

---

## 14. Subscription-Gated Trial Access
**Priority:** Low | **Effort:** Medium | **Category:** Business Logic

Currently no org can subscribe until manually verified (billing/checkout requires `withVerifiedOrg`). Consider allowing unverified orgs to start trials with limited access (create drafts only, no search).

**Status:** [x] Removed `withVerifiedOrg` guard from `POST /billing/checkout`. Unverified orgs can now start Stripe trials immediately after signup. Access remains gated elsewhere: search requires `withVerifiedOrg`, so trial orgs can create report drafts but can't search. Natural funnel: trial → verification → full access.

---

## Additional Ideas (added during implementation)

### 15. Onboarding Completion Tracking
**Priority:** Medium | **Effort:** Small | **Category:** UX/Analytics

No telemetry on where orgs drop off in the signup → onboarding → verification → subscription funnel. Adding an `onboardingStep` field to Organization (or a separate `onboarding_events` table) would let you identify friction points and send targeted follow-up emails via n8n.

**Status:** [x] Already implemented. `OnboardingStep` enum with 4 stages: org_created (default), verification_requested (verify endpoint), plan_selected (billing/checkout), active (Stripe webhook). Admin dashboard displays onboarding funnel chart via metrics API.

### 16. Admin Dashboard for Platform Operations
**Priority:** High | **Effort:** Medium | **Category:** Operations

The duplicate detection endpoint (item 12) and verification workflow (item 5) both need an admin UI. Currently platform admins have no way to review verification requests, merge duplicate principals, or monitor system health without direct DB access. A `/app/admin` section with verification queue, duplicate review, and basic metrics would close this gap.

**Status:** [x] Fully implemented. 5 admin pages: Dashboard (metrics + onboarding funnel), Create Org (form + Clerk invitation), Verifications (approve/reject queue), Duplicates (similarity detection + merge), Analytics (tier breakdown + rejected queries + volume chart). Layout with auth check + navigation. Platform admin guard via `/admin/status` API.

### 17. Webhook Retry + Dead Letter Queue
**Priority:** Medium | **Effort:** Small | **Category:** Reliability

All n8n webhook triggers (verification, virus scan, notifications) are fire-and-forget. If n8n is down or the webhook fails, the event is lost silently. A lightweight `webhook_outbox` table with retry logic (or leveraging n8n's built-in retry) would make these reliable. Could also use Supabase Database Webhooks as an alternative.

**Status:** [x] Implemented `WebhookOutbox` model with `lib/notify.ts` (outbox pattern) and `cron/process-outbox` (batch processor). Features: exponential backoff (30s/60s/120s), max 3 attempts, 10s fetch timeout, 7-day cleanup of sent entries. Runs every minute via Vercel Cron.

### 18. Search Result Caching (Redis/Edge)
**Priority:** Low (until scale) | **Effort:** Medium | **Category:** Performance

Identical searches by different users in the same org hit the DB every time. Short-TTL caching (60s) of search results keyed by `orgId + queryHash` would reduce DB load significantly for common lookups. Upstash Redis is already configured for rate limiting, so the infrastructure is in place.

**Status:** [x] Created `lib/search-cache.ts` with `getCachedSearch()` and `setCachedSearch()`. Cache key: `search:{orgId}:{sha256(queryParams)}`, 60s TTL, graceful degradation when Redis unavailable. Integrated into search endpoint.

---

## Pre-Deploy Hardening (added during final audit)

### 19. Block Downloads of Quarantined Evidence
**Priority:** Critical | **Effort:** Tiny | **Category:** Security

The evidence download endpoint (`GET /reports/:id/evidence/:id/download-url`) doesn't check `scanStatus`. Quarantined files (malware detected by virus scan) can still be downloaded by any user with access.

**Fix:** Add `scanStatus` check before generating signed URL. Return 403 for quarantined, 202 for pending (scan in progress).

**Status:** [x] Added `scanStatus` guard after evidence lookup in download-url route. Quarantined → 403, Pending → 202, Clean → proceeds to generate signed URL.

---

### 20. Restrict Admin Endpoints to Platform Admins
**Priority:** Critical | **Effort:** Tiny | **Category:** Security

`GET /admin/principals/duplicates` is accessible to any `org_admin` of any org — privilege escalation. Admin endpoints should be restricted to a platform admin role or a hardcoded allowlist of admin user IDs until a proper role is implemented.

**Fix:** Check `user.userId` or `user.orgId` against an env var `PLATFORM_ADMIN_IDS` allowlist.

**Status:** [x] Added `PLATFORM_ADMIN_IDS` env var check. If set (comma-separated user IDs), only those users can access admin endpoints. If unset, falls back to `org_admin` role check for dev environments.

---

### 21. Rate-Limit Public Disputes Endpoint
**Priority:** Critical | **Effort:** Small | **Category:** Security

`POST /disputes` is fully public (no auth). No rate limiting, no CAPTCHA. An attacker could flood the system with spam disputes against any report, creating a DoS on compliance teams.

**Fix:** IP-based rate limiting via Upstash (already installed). Limit: 5 disputes/hour per IP.

**Status:** [x] Added IP-based rate limiting (5/hour sliding window) using Upstash. Extracts IP from `x-forwarded-for`. Returns 429 with `X-RateLimit-*` headers when exceeded. Gracefully skips when Upstash not configured.

---

### 22. Fix WORM Audit Log Overwrites
**Priority:** High | **Effort:** Tiny | **Category:** Data Safety

`mirrorToStorage()` in `lib/audit.ts` uses `upsert: true`, so the second audit entry for the same org+day overwrites the first. Each entry should use a unique path (include the audit log ID or UUID in the filename).

**Fix:** Change path to include a unique ID: `{YYYY}/{MM}/{DD}/{orgId}/{uuid}.json`.

**Status:** [x] Changed path to `{YYYY}/{MM}/{DD}/{orgId}/{uuid}.json`. Removed `upsert: true`. Removed retry/conflict handling. Each entry now immutable with unique path via `crypto.randomUUID()`.

---

### 23. Configure Prisma Connection Pooling for Serverless
**Priority:** High | **Effort:** Tiny | **Category:** Infrastructure

`prisma.config.ts` only has `url`. On Vercel serverless, each invocation opens a new connection. Need Supabase pooler URL (port 6543) as `url` and direct connection (port 5432) as `directUrl`.

**Fix:** Env var management only — no code change needed. Prisma 7 removed `directUrl` from both schema.prisma and prisma.config.ts. Set `DATABASE_URL` to Supabase pooler URL (port 6543 with `?pgbouncer=true`) for runtime. Swap to direct URL (port 5432) only when running `prisma migrate`. Supabase's Supavisor handles connection pooling.

**Status:** [x] No code change needed. Documented env var strategy: `DATABASE_URL` → pooler (6543), swap to direct (5432) for migrations only.

---

### 24. Add Security Headers
**Priority:** High | **Effort:** Small | **Category:** Security

`next.config.ts` is empty — no `Content-Security-Policy`, `X-Frame-Options`, `X-Content-Type-Options`, or `Strict-Transport-Security`. Critical for a financial data platform.

**Fix:** Add `headers()` config to `next.config.ts`.

**Status:** [x] Added 6 security headers via `next.config.ts headers()`: X-Frame-Options (DENY), X-Content-Type-Options (nosniff), Referrer-Policy, X-DNS-Prefetch-Control, Strict-Transport-Security (1 year + includeSubDomains), Permissions-Policy. CSP omitted for now (Clerk inline scripts need nonce setup).

---

### 25. Health Check with DB Connectivity
**Priority:** High | **Effort:** Tiny | **Category:** Infrastructure

Health endpoint just returns `{"status":"ok"}`. A deployment could appear healthy while DB is unreachable.

**Fix:** Add `prisma.$queryRaw` ping. Return degraded status if DB is down.

**Status:** [x] Health endpoint now runs `SELECT 1` against the database. Returns `{"status":"ok","database":"connected"}` (200) or `{"status":"degraded","database":"unreachable"}` (503).

---

### 26. Structured Logging with Request IDs
**Priority:** Medium | **Effort:** Small | **Category:** Observability

All error logging uses `console.error` with ad-hoc tags. No request ID propagation. In Vercel Logs, no way to correlate entries from the same request.

**Fix:** Create `lib/logger.ts` that extracts `x-vercel-id` and prefixes all log lines. Use throughout API routes.

**Status:** [x] Created `lib/logger.ts` with `createLogger(scope, req?)`. Outputs structured JSON with `level`, `scope`, `msg`, `requestId`, `ts`. Wired into search endpoint as first adoption. Other routes can migrate incrementally.

---

### 27. Add `withActiveSubscription` Guard to Report Endpoints
**Priority:** Medium | **Effort:** Tiny | **Category:** Security/Business

`POST /reports`, `POST /reports/:id/submit`, evidence upload, and evidence download don't check subscription status. An org whose subscription lapsed could still create/submit reports and upload evidence.

**Fix:** Add `withActiveSubscription` to the guard chain on report creation, submission, and evidence endpoints.

**Status:** [x] Added `withActiveSubscription` guard to: `POST /reports`, `POST /reports/:id/submit`, `POST /reports/:id/evidence/upload-url`, `POST /reports/:id/evidence/confirm`. Returns 402 if subscription not active/trialing.

---

### 28. Audit-Log Stripe Payment Failures
**Priority:** Medium | **Effort:** Tiny | **Category:** Compliance

The Stripe webhook `invoice.payment_failed` handler updates status but doesn't log an audit entry. Failed payments are important compliance events.

**Fix:** Add a system-level audit log entry for payment failures (new `payment_failed` audit action).

**Status:** [x] Added `payment_failed` to AuditAction enum (Prisma + shared). Stripe webhook now creates audit log entry with invoiceId, amountDue, currency, attemptCount on `invoice.payment_failed` events.

---

### 29. Evidence Orphan Cleanup
**Priority:** Medium | **Effort:** Small | **Category:** Storage

When `upload-url` is called but `confirm` is never called, the file stays in Supabase Storage with no DB record. Over time this wastes storage.

**Fix:** n8n cron workflow or Supabase function to purge unconfirmed uploads older than 24 hours.

**Status:** [x] Created `cron/cleanup-evidence/route.ts` as a Vercel Cron endpoint (daily at 3 AM UTC). Three-level folder traversal through Supabase Storage, cross-references against `evidence_attachments.storage_key`, deletes orphans older than 24 hours. Safety guards: 200 deletion cap per run, pagination, graceful error handling per folder. Added to `vercel.json`.

---

### 30. Cache `resolveUser()` DB Lookup
**Priority:** Low | **Effort:** Small | **Category:** Performance

Every authenticated API call queries the `users` table. At scale, this is unnecessary overhead. Clerk session claims could carry `orgId` and `role` to avoid the DB hit.

**Fix:** Embed org/role in Clerk `publicMetadata` → read from JWT claims in `resolveUser()`. Fall back to DB if claims missing.

**Status:** [x] Already implemented. `resolveUser()` reads userId, orgId, role, orgVerified from Clerk `publicMetadata` JWT claims (fast path, no DB query). Falls back to DB lookup only when metadata is missing or incomplete. Clerk invitations and webhook sync both set publicMetadata on user records.

---

### 31. Configure Supabase Storage Bucket Policies
**Priority:** High | **Effort:** Tiny | **Category:** Data Safety

Both `evidence` and `audit-logs` buckets need retention policies configured in Supabase dashboard. The `audit-logs` bucket should be immutable/append-only. Manual step — no code change needed.

**Status:** [x] Created `prisma/sql/005_supabase_storage_policies.sql` with idempotent bucket creation, RLS policies, and WORM protection for audit-logs. Evidence bucket: service_role-only INSERT/SELECT/UPDATE/DELETE (10 MB limit). Audit-logs bucket: service_role-only INSERT/SELECT, no UPDATE/DELETE policies (WORM via RLS default-deny). Apply via Supabase SQL Editor before first production deploy.

---

## Comprehensive Audit (Feb 2025)

Items discovered during full codebase audit covering dead code, test gaps, audit coverage, security, cache, ML, and automation.

---

### 32. Delete Dead UI Components & Unused Dependencies
**Priority:** High | **Effort:** Tiny | **Category:** Cleanup

Unused shadcn components and npm packages adding bundle bloat:
- `components/ui/sheet.tsx` — 0 imports (143 lines)
- `components/ui/dropdown-menu.tsx` — 0 imports (258 lines)
- `components/ui/form.tsx` — self-referential only, no page uses it
- `@hookform/resolvers` — installed, never imported
- `radix-ui` (bare package) — specific `@radix-ui/*` packages are used instead

**Status:** [x] Deleted `sheet.tsx`, `dropdown-menu.tsx`, `form.tsx`. Removed `@hookform/resolvers` and `radix-ui` from package.json. Type check passes.

---

### 33. Wire Missing Audit Log Events
**Priority:** High | **Effort:** Small | **Category:** Compliance

`AuditAction` enum defines 17 actions. 13 are wired, 4 are not:
- `create_dispute` — defined but `POST /disputes` doesn't call `logAudit`
- `export` — defined but no export feature exists (placeholder)
- `login` / `logout` — Clerk handles auth; could log via Clerk webhook events

Additionally, these events had NO audit action defined OR logged:
- Evidence upload (`upload_evidence`) — no trail for who uploaded what
- Principal merge (was reusing `update_report`)

Remaining unlogged (acceptable):
- User invite / role change (future item)
- Org signup (future item)

**Status:** [x] Added `upload_evidence` and `principal_merge` to AuditAction enum (shared + Prisma). Wired `upload_evidence` in evidence confirm endpoint. Changed principal merge from `update_report` to `principal_merge`. Added `console.info` for anonymous dispute creation (public endpoint, no user context for logAudit).

---

### 34. Move Virus Scan Trigger to Outbox Pattern
**Priority:** High | **Effort:** Small | **Category:** Reliability

`triggerVirusScan()` in `evidence/confirm/route.ts` uses raw `fetch()` — fire-and-forget. If n8n is down, the scan never happens and evidence stays in `pending` status forever. Should use the existing outbox pattern (`sendNotification()`) for reliable delivery.

**Status:** [x] Added `virus_scan` event type to `lib/notify.ts`. Replaced `triggerVirusScan()` in evidence confirm with `sendNotification("virus_scan", ...)`. Deleted raw fetch function. Now uses outbox pattern with retry + exponential backoff.

---

### 35. Lock Evidence on Published Reports
**Priority:** High | **Effort:** Small | **Category:** Data Integrity

Published reports can currently have evidence added or deleted (via cascade). Evidence should be immutable once a report reaches `published` status. The evidence upload endpoint checks org ownership but NOT report status.

**Fix:** Add status check to `upload-url` and `confirm` endpoints: reject if `report.status` is `published` or `amended`.

**Status:** [x] Added status guard to both `upload-url` and `confirm` endpoints. Returns 409 `REPORT_LOCKED` if report status is not `draft` or `pending_approval`.

---

### 36. Rate-Limit Evidence Downloads
**Priority:** Medium | **Effort:** Small | **Category:** Security

Evidence download endpoint has no rate limiting. A user could script mass-download of all evidence files for data scraping. Add org-based rate limit (50 downloads/hour).

**Status:** [x] Added `DOWNLOAD_LIMITS` to `lib/rate-limit.ts` (50/200/1000 per hour by plan). Created `checkDownloadRateLimit()` function. Applied to evidence download-url endpoint with `X-RateLimit-*` headers on responses.

---

### 37. Tests for SSN Encryption (lib/ssn.ts)
**Priority:** Critical | **Effort:** Small | **Category:** Testing

SSN encryption/decryption/hashing is untested. Must verify:
- `encryptSsnLastFour` → `decryptSsnLastFour` round-trip correctness
- `hashSsnLastFour` determinism (same input → same hash)
- Different inputs → different hashes
- Input validation (reject non-4-digit strings)
- `isSsnEnabled()` behavior with/without env vars

**Status:** [x] Created `apps/web/src/__tests__/ssn.test.ts` with 17 tests: hash determinism, different inputs → different hashes, hex format validation, input validation (rejects non-4-digit), encrypt produces base64, same input → different ciphertext (random IV), encrypt/decrypt round-trip, tampered ciphertext fails GCM auth, isSsnEnabled with/without env vars.

---

### 38. Tests for Auth Guards (lib/api.ts)
**Priority:** Critical | **Effort:** Medium | **Category:** Testing

The auth guard chain (`withAuth`, `withVerifiedOrg`, `withActiveSubscription`, `withRoles`, `withPlatformAdmin`) is the security boundary for all API routes. Zero test coverage.

Must verify:
- 401 when not authenticated
- 403 when org not verified
- 402 when subscription inactive
- 403 when role doesn't match
- 403 when not platform admin
- Correct user context passed through guard chain

**Status:** [x] Created `apps/web/src/__tests__/api-guards.test.ts` with 30 tests: apiSuccess/apiError response shape, withAuth 401, withVerifiedOrg 403, withRoles 403 + multi-role, withActiveSubscription 402 + trialing/active pass, isPlatformAdmin with/without PLATFORM_ADMIN_IDS, withPlatformAdmin guard, parseQuery with Zod, guard composition chains.

---

### 39. Tests for Report State Transitions
**Priority:** High | **Effort:** Medium | **Category:** Testing

Report lifecycle (draft → pending_approval → published → amended/retracted) has no tests verifying:
- Valid transitions succeed
- Invalid transitions return 409 (e.g., draft → published skipping approval)
- Version tracking increments correctly
- Materialized view refresh triggers
- Audit events logged on each transition

**Status:** [x] Created `apps/web/src/__tests__/report-transitions.test.ts` with 46 tests: submit (9), approve (9), retract (9), update/PATCH (13), comprehensive invalid transitions (6). Verifies 404/409 responses, state changes, version snapshots, audit logging, notifications, materialized view refreshes.

---

### 40. Tests for Search Multi-Signal Scoring
**Priority:** High | **Effort:** Medium | **Category:** Testing

The multi-signal search engine has complex scoring logic untested at the integration level:
- Cross-signal boost calculation (+0.05 per additional signal, cap 0.99)
- Tier ordering (SSN > FEIN > phone > name > fuzzy)
- 7-year display window filtering
- Cache hit/miss behavior
- Rate limit enforcement
- Soundex phonetic matching

**Status:** [x] Created `apps/web/src/__tests__/search-scoring.test.ts` with 17 tests: SSN deterministic match, license match, fuzzy name match, threshold exclusion, multi-signal union + cross-signal boost, score cap at 0.99, confidence-based sort order, deterministic-before-fuzzy ordering, cached result returns, cache setting on fresh search, 429 on rate limit exceeded, SSN disabled warning, state boost +0.05, no boost for non-matching state, page size limiting, disambiguation warning, confidence rounding.

---

### 41. Associate Network Detection in Search
**Priority:** Medium | **Effort:** Medium | **Category:** ML/Search Quality

`PrincipalAssociate` data is captured during report creation but the search endpoint only matches associate names in Tier 3d. A 2-hop BFS (`principal → associate → other principal`) could flag related entities: "Also found: related entity via ownership."

**Fix:** After search results are scored, query `principal_associates` for all matched principals. If any associates are themselves principals (by `name_normalized` match), include those principals in results with a `related_via` signal.

**Status:** [x] Added 2-hop associate network detection to search endpoint. After cross-signal boosting, queries associates of matched principals, then looks up those associates as principals. Guard: only runs when 1-50 candidates (avoids explosion). Network-discovered principals added with score 0.3, tier "fuzzy", signal "network_associate". Capped at 10 discoveries. Automatically included in report summary batch loading.

---

### 42. Health Check: Add Redis + Storage Checks
**Priority:** Medium | **Effort:** Small | **Category:** Observability

Health endpoint only checks Postgres connectivity. Missing checks for:
- Upstash Redis (rate limiting + cache)
- Supabase Storage (evidence + audit logs)
- Overall service dependency status

**Status:** [x] Expanded health endpoint with parallel `Promise.allSettled()` checks for Postgres, Redis (ping), and Supabase Storage (listBuckets). Returns per-service status (connected/unreachable/not_configured). 503 if any configured service unreachable, 200 otherwise. Unconfigured services don't affect overall status.

---

### 43. Expand Structured Logging Adoption
**Priority:** Medium | **Effort:** Small | **Category:** Observability

`createLogger()` is only used in the search endpoint. All other routes use plain `console.error` with ad-hoc tags. Migrate remaining routes to structured JSON logging for Vercel Logs correlation.

**Status:** [x] Migrated 27 route files from `console.error`/`console.warn` to `createLogger()`. All API routes now produce structured JSON logs with scope, request ID (from `x-vercel-id`), and timestamp. Only `lib/audit.ts` and `lib/notify.ts` retain `console.error` (intentional for internal error logging).

---

### 44. Materialized View Safety Net Cron
**Priority:** Low | **Effort:** Small | **Category:** Reliability

`refreshReportSummaries()` is fire-and-forget. If it fails silently, the `principal_report_summaries` materialized view becomes stale. Add a periodic force-refresh cron (every 5 minutes) as a safety net.

**Status:** [x] Created `cron/refresh-views/route.ts` with CRON_SECRET auth, `REFRESH MATERIALIZED VIEW CONCURRENTLY`, duration logging. Added to `vercel.json` with `*/5 * * * *` schedule.

---

### 45. Trial Expiring + Stale Draft Cron Notifications
**Priority:** Medium | **Effort:** Small | **Category:** Automation

Two notification types are defined in `notify.ts` but never triggered:
- `trial_expiring` — needs cron querying `trial_ends_at < NOW() + 3 days`
- `stale_draft` — needs cron querying reports with status `draft` created > 90 days ago

Both should be new cron endpoints processed by Vercel Cron alongside `process-outbox`.

**Status:** [x] Created `cron/trial-expiring/route.ts` (queries orgs with trial ending within 3 days, sends `trial_expiring` notification) and `cron/stale-drafts/route.ts` (queries drafts > 90 days old, batch limit 50, sends `stale_draft` notification). Both protected by CRON_SECRET. Added to `vercel.json` with daily 9 AM UTC schedule.

---

### 46. ML Threshold Tuning from Match Feedback
**Priority:** Medium | **Effort:** Medium | **Category:** ML

`PrincipalMatchFeedback` table collects confirm/reject data. Once 500+ entries exist, run logistic regression on `(matchTier, matchScore, signalCount, stateMatch) → confirmed` to derive optimal per-tier thresholds, replacing hardcoded `MATCH_THRESHOLD_*` constants.

Prerequisites: Production usage generating feedback data. Analytics endpoint (`GET /admin/search-analytics`) already provides confirmation rates.

**Status:** [~] Deferred — requires 500+ production feedback entries. See also #74.

---

### 47. LLM Narrative Quality Scoring
**Priority:** Low | **Effort:** Medium | **Category:** ML/UX

Report `narrativeSummary` is free text with no quality validation. An LLM prompt could score completeness (0-100) based on: event timeline, parties involved, amounts, supporting evidence references. Block submission below threshold (e.g., 60).

**Status:** [x] Created `lib/narrative-scoring.ts` using Anthropic Messages API (Claude Haiku 4.5) via native fetch. Scores 0-100 across 4 criteria: factual specificity, completeness, clarity/actionability, professional tone. Fire-and-forget integration in `POST /reports` — after report creation, async call scores narrative and updates `narrativeScore` column. Three-tier error handling (API key missing, HTTP error, JSON parse failure) — never blocks report creation. 10-second timeout via AbortController. Added `narrativeScore Int?` column to Report model.

---

### 48. Shell Company Detection via Associate Graph
**Priority:** Low | **Effort:** Large | **Category:** ML/Fraud Detection

Use community detection (Louvain algorithm) on the associate graph to find clusters of principals sharing the same officers/registered agents. Surfaces evasion tactics where contractors create new LLCs under the same ownership after defaults.

**Status:** [x] Created `GET /api/v1/admin/clusters` (platform admin only). Raw SQL groups `principal_associates` by `name_normalized` to find associates on 2+ principals. Risk scoring: 10pts per shared principal, +20 for paid claims, +15 for temporal proximity, cap 100. Supports `type` filter ("all" or "registered_agent") and `minShared` param. Created admin UI page at `/app/admin/clusters` with filter controls, risk score badges (color-coded), and linked principal details. Added "Clusters" to admin nav.

---

### 49. Content Security Policy (CSP) Header
**Priority:** Medium | **Effort:** Medium | **Category:** Security

CSP header was omitted from security headers (item 24) because Clerk uses inline scripts. Requires nonce-based CSP setup with Next.js middleware to generate per-request nonces.

**Status:** [x] Added CSP header to `next.config.ts` with allowlists for Clerk, Supabase, Stripe, Upstash, and Cloudflare domains. Uses `'unsafe-inline'` for scripts (Clerk compatibility). Directives: default-src, script-src, style-src, img-src, font-src, connect-src, frame-src, worker-src. Nonce-based upgrade deferred until Clerk supports it.

---

### 50. Evidence Hash Verification on Download
**Priority:** Low | **Effort:** Small | **Category:** Data Integrity

SHA-256 hash is stored on evidence upload (integrity check) but never verified on download. Re-hashing the file before generating a signed URL would detect storage-level tampering.

**Status:** [x] Download response now includes `sha256` and `filename` alongside `downloadUrl`. Clients can verify file integrity after download by comparing SHA-256 hash. Server-side re-hashing not feasible (signed URL pattern — file doesn't pass through our server).

---

## Anti-Evasion & Usability Fortification (Feb 2025)

Items focused on catching contractor evasion techniques (name manipulation, re-incorporation, state hopping, shell companies, family fronts) by closing the gap between backend capabilities and frontend data collection/search exposure.

---

### 51. Add SSN, FEIN, Phone, DOB to Report Creation Wizard
**Priority:** Critical | **Effort:** Medium | **Category:** Anti-Evasion / UX

The backend API and Prisma schema support SSN (encrypted), FEIN, phone, and DOB — but the report creation wizard UI doesn't collect any of them. This is the **single biggest gap** in evasion detection. Without these identifiers, name-changers and re-incorporators slip through.

**Fix:** Add fields to Step 1 (Principal) of the report creation wizard:
- SSN Last 4 (individuals only) — with privacy explanation
- FEIN (businesses) — with note about cross-entity matching
- Phone Number — with note about matching across entities
- Date of Birth (individuals) — for future matching

**Status:** [x] Added to Step 1 of `reports/new/page.tsx`. FEIN shown for businesses, SSN required for individuals (numeric-only input, 4-digit validation in canAdvance). Phone and DOB fields added. All wired into API submission payload. Guidance callout explains why identifiers matter for evasion detection.

---

### 52. Add Spouse and Associate Fields to Report Creation Wizard
**Priority:** Critical | **Effort:** Medium | **Category:** Anti-Evasion / UX

Associates (`PrincipalAssociate` model) are collected by the API but not exposed in the UI. Spouse name and associate data are critical for catching evasion via family fronts — when a defaulted contractor opens a new entity under a spouse or partner's name.

**Fix:** Add expandable "Known Associates" section to Step 1:
- Spouse name field
- Dynamic associate list (up to 5): name, relationship type (owner/partner/officer/etc.), optional SSN last 4
- Contextual guidance explaining WHY this data matters for the surety community

**Status:** [x] Added spouse name field (individuals only) with help text about family front evasion. Dynamic associate list with Add/Remove buttons (max 5), relationship dropdown (7 types), optional SSN last 4. Guidance callout explains importance. Associates shown in review step. All wired into API payload.

---

### 53. Add Advanced Search Fields (SSN, FEIN, Phone)
**Priority:** Critical | **Effort:** Small | **Category:** Anti-Evasion / UX

The search UI only exposes 3 of 7 available signals (name, state, license). SSN, FEIN, and phone matching are fully implemented in the backend but unreachable from the UI. A collapsible "Advanced Search" section would unlock deterministic and strong-tier matching for agents who have this data.

**Fix:** Add collapsible "Advanced Filters" section to search form:
- SSN Last 4 (with privacy note)
- FEIN
- Phone Number
- Guidance text explaining when to use these for maximum confidence

**Status:** [x] Added collapsible "Advanced Search" toggle with ChevronUp/Down icon. Three fields: SSN Last 4 (maxLength 4), Federal EIN, Phone Number. Each has contextual help text about matching capability. All wired into POST body. Fields only sent when non-empty.

---

### 54. Show Match Signal Badges in Search Results
**Priority:** High | **Effort:** Small | **Category:** UX / Anti-Evasion

The backend returns `matchSignals` on each search result (e.g., `["name_fuzzy", "phone", "associate"]`) but the UI only shows the confidence percentage and tier. Displaying which signals triggered the match helps agents understand WHY a result appeared and whether it warrants investigation — especially for fuzzy associate/network matches.

**Fix:** Render small badges below each result showing matched signals: `SSN Match`, `License`, `Phone`, `Associate`, `Network`, `Alias`, `FEIN`, etc.

**Status:** [x] Added `SIGNAL_LABELS` map (11 signal types) with display labels and Badge variants (default for deterministic, secondary for strong, outline for fuzzy). "Matched:" row rendered below report counts on each result card when signals are present.

---

### 55. Search Page Evasion Tips Panel
**Priority:** High | **Effort:** Tiny | **Category:** UX / Education

No guidance exists helping users understand common evasion patterns or how to structure searches to catch them. A collapsible "Search Tips" card above results would educate users on cross-state searching, identifier-based matching, and reviewing low-confidence results.

**Fix:** Add a collapsible Card with tips:
- Search without state filter to catch relocators
- Try name variations (abbreviations, initials, maiden names)
- Always include SSN/FEIN/license when available
- Review "Medium" and "Low" confidence matches — name-changers often surface at 60-70%
- Check associate connections on each result

**Status:** [x] Collapsible "Search Tips: Catching Evasion" card with Lightbulb icon and 5 actionable tips. Dashed border styling to differentiate from the search form. Collapsed by default to not overwhelm new users.

---

### 56. Report Creation Guidance Prompts
**Priority:** High | **Effort:** Tiny | **Category:** UX / Education

The report creation wizard has field labels but no contextual guidance explaining WHY certain data matters for the surety community. Step-specific callout boxes would drive better data quality and make reporters understand they're contributing to industry-wide evasion detection.

**Fix:** Add guidance callouts per step:
- Step 1 (Principal): Explain alias importance, "Common evasion: re-incorporation under new name"
- Step 1 (Associates): Explain family front pattern, "Include owners, officers, spouses, guarantors"
- Step 2 (Event): Clarify event type definitions with examples
- Step 4 (Narrative): Prompt for specific details that aid identification

**Status:** [x] Four guidance callouts added: Step 1 (principal naming + alias importance), Step 1 identifiers section (why SSN/FEIN matter), Step 1 associates (family front evasion), Step 2 (event classification), Step 4 (narrative detail guidance). Styled as subtle muted background with border.

---

### 57. Enhanced "No Results" Guidance
**Priority:** Medium | **Effort:** Tiny | **Category:** UX / Education

When search returns 0 results, the current message is just "No principals found matching your search criteria." This is a missed opportunity to guide agents toward alternative search strategies that might catch evasion.

**Fix:** Replace with actionable guidance:
- "Try searching without a state filter — principals may have relocated"
- "Try shorter name fragments (e.g., 'Smith' instead of 'Smith Construction LLC')"
- "If you have SSN or FEIN, use Advanced Search — these catch name changes"
- "No results doesn't mean no risk — the principal may not have been reported yet"

**Status:** [x] Replaced generic empty state with "No principals found" heading + "This doesn't mean no risk. Try:" + 4 numbered suggestions (remove state filter, shorter fragments, use SSN/FEIN, alternate spellings). Footnote: "No results may simply mean this principal hasn't been reported yet."

---

### 58. Cross-Entity Address Matching
**Priority:** Medium | **Effort:** Large | **Category:** Anti-Evasion (Future)

Same business or registered agent address across entities with different names is a strong evasion indicator. Currently no address data is collected or matched.

**Fix:** Add address fields to Principal model (business address, registered agent address). Normalize and match during search. Flag when multiple entities share an address.

**Status:** [x] Added `address1`, `address2`, `city`, `addressState`, `zip` columns to Principal model (schema migration applied via `prisma db push`). Added address fields to `CreatePrincipalSchema` in shared package. Report creation route saves address fields on principal create/update. Report wizard UI collects address with contextual guidance about shell company detection. Search endpoint includes Tier 4 address matching — cross-references city+state+zip of matched principals to find related entities at same address. "Address" signal badge added to search results.

---

### 59. Registered Agent Clustering
**Priority:** Medium | **Effort:** Large | **Category:** Anti-Evasion (Future)

When the same registered agent appears on multiple entities that have bond claims, that's a pattern worth proactive alerting. Currently no registered agent data is tracked separately from associates.

**Fix:** Extract registered agent as a first-class entity or dedicated associate type. Run periodic clustering to surface suspicious agent patterns. Admin alert when an agent appears on 3+ entities with claims.

**Status:** [x] Implemented as part of #48 (shell company clustering). The `GET /api/v1/admin/clusters` endpoint supports `type=registered_agent` filter to specifically surface agents appearing on 2+ principals. Risk scoring accounts for paid claims and temporal proximity. Admin UI at `/app/admin/clusters` has a dropdown filter for "Registered Agent" type specifically.

---

### 60. Temporal Clustering Alerts
**Priority:** Low | **Effort:** Large | **Category:** Anti-Evasion (Future)

When a new entity is created shortly after a similar entity in the same state was reported for default, that's suspicious. Currently no proactive alerting for temporal patterns.

**Fix:** Background job comparing new principal creation timestamps against recent reports. Alert admin when a new entity appears within 90 days of a similar entity's default, especially if shared associates exist.

**Status:** [x] Created `GET /api/v1/cron/suspicious-entities` cron job. Scans principals created in last 7 days against older principals with published reports. Uses pg_trgm similarity > 0.4, shared FEIN, shared state, shared associates (2-hop). Scoring: name similarity (0-40), shared associates (+20 each), same FEIN (+30), same state (+10), temporal proximity (0-10). Threshold: score >= 30 triggers `suspicious_entity` notification via WebhookOutbox. Max 20 per run. Added to `vercel.json` on daily 6 AM UTC schedule.

---

### 61. FEIN-to-Entity History Lookup
**Priority:** Low | **Effort:** Large | **Category:** Anti-Evasion (Future)

IRS EIN records can reveal prior entity names associated with the same tax ID. Integrating a commercial EIN lookup API would surface entity history that contractors try to hide by re-incorporating.

**Status:** [x] Internal FEIN history linking implemented. Principal detail API now queries for other principals sharing the same FEIN and returns them as `linkedEntities`. Principal detail page displays "Related Entities (Same FEIN)" section with clickable links to each entity. External IRS EIN API integration deferred (requires vendor selection).

---

## Comprehensive Audit Phase 2 (Feb 2025)

Items discovered during full codebase audit covering dead code, incomplete wiring, test gaps, observability, caching, and ML/LLM opportunities.

---

### 62. Display Narrative Quality Scores in Report UI
**Priority:** High | **Effort:** Small | **Category:** UX/ML

`narrativeScore` (0-100) is computed via Claude Haiku on report creation and stored in `Report.narrativeScore`, but never displayed. Reporters get no feedback on narrative quality, and admins can't see score distribution.

**Fix:** Show score badge on report detail page. Add quality feedback text from LLM response. Consider adding to report list view as a column.

**Status:** [x] Added `narrativeScoreBadge()` to report detail page. Displays quality tier (High Quality >=80, Acceptable >=60, Needs Improvement <60) as colored Badge next to Narrative Summary heading. Score visible to reporters as feedback on data quality.

---

### 63. Webhook Handler Tests (Clerk, Stripe, Scan-Result)
**Priority:** Critical | **Effort:** Medium | **Category:** Testing

Zero test coverage on revenue-critical and security-critical webhook handlers:
- Clerk webhook: user sync, invitation flow, signature verification
- Stripe webhook: subscription lifecycle, payment failures, signature verification
- Scan-result webhook: virus scan callback, evidence status update

**Fix:** Create `apps/web/src/__tests__/webhooks.test.ts` with mocked Svix/Stripe signature verification.

**Status:** [x] Created `apps/web/src/__tests__/webhooks.test.ts` with 26 tests covering all 3 webhook handlers. Tests cover signature verification, event type handling (user.created with invitation activation, user.updated, user.deleted, checkout.session.completed, subscription updates/deletes, payment failures, scan results), and error paths.

---

### 64. Cron Job Health Dashboard
**Priority:** High | **Effort:** Medium | **Category:** Observability

6 cron jobs run on Vercel with no centralized visibility. Failures are only visible in Vercel's cron execution logs. No admin UI shows execution history, success rates, or alerts.

**Fix:** Add `CronExecutionLog` model (jobName, startedAt, duration, status, result). Log execution in each cron handler. Create `/admin/cron` page showing history table.

**Status:** [x] Added `CronExecutionLog` model to Prisma schema. Created `lib/cron.ts` with `withCronLogging()` wrapper that handles auth, timing, structured logging, and DB execution logging. Refactored all 7 cron handlers to use the wrapper (removed ~70 lines of duplicated auth/error boilerplate). Created `GET /api/v1/admin/cron-logs` API with per-job 24h summary stats. Created `/admin/cron` page with summary cards, filterable execution log table, and pagination.

---

### 65. Search Cache Invalidation
**Priority:** High | **Effort:** Small | **Category:** Performance

Search results cached with 60s TTL but no explicit invalidation. When a report is published/amended/retracted, search cache remains stale until TTL expires. Org could search, publish a report, search again, and not see their own report.

**Fix:** Add `invalidateSearchCache(orgId)` to `lib/search-cache.ts`. Call from report state change handlers (submit, approve, retract, amend). Use Redis `SCAN` + `DEL` for `search:{orgId}:*` keys.

**Status:** [x] Added `invalidateSearchCache(orgId)` using Redis SCAN + DEL for `search:{orgId}:*` prefix. Called from approve, retract, and PATCH (amend) route handlers. Fire-and-forget with silent error handling (60s TTL is the safety net).

---

### 66. Admin Alerts Page for Suspicious Entities
**Priority:** High | **Effort:** Medium | **Category:** Anti-Evasion/UX

`suspicious-entities` cron detects phoenix company patterns and queues n8n notifications, but no admin UI exists to review flagged matches. Platform admins must rely on n8n webhook delivery to know about detections.

**Fix:** Add `SuspiciousEntityMatch` model (or query outbox for `suspicious_entity` events). Create `/admin/alerts` page showing flagged matches with scores, reasons, linked principals.

**Status:** [x] Created `GET /api/v1/admin/alerts` (platform admin only) querying `webhookOutbox` for `suspicious_entity` events. Admin UI at `/app/admin/alerts` shows risk scores, linked principal names, match reasons. Added "Alerts" to admin nav.

---

### 67. Evidence Scan Status Display in UI
**Priority:** High | **Effort:** Small | **Category:** UX/Security

Evidence scan status is enforced on download (quarantined = 403, pending = 202) but users see no indication. They'll get cryptic errors without understanding why a download failed.

**Fix:** Include `scanStatus` in evidence list API response. Show icon/badge on evidence attachments: pending (clock), clean (checkmark), quarantined (warning).

**Status:** [x] Added `scanStatus` to evidence select in report detail API. Report detail UI now shows scan status icons (CheckCircle green=clean, Clock yellow=pending, AlertTriangle red=quarantined). Download button disabled for quarantined files with "Blocked" label.

---

### 68. Extract Shared Redis Singleton
**Priority:** Medium | **Effort:** Tiny | **Category:** DX/Performance

Two separate Redis instances created: `search-cache.ts` and `rate-limit.ts` each create their own Upstash client. Wastes connections and duplicates configuration logic.

**Fix:** Extract to `lib/redis.ts` with lazy singleton pattern (matching `supabase.ts` and `stripe.ts` patterns). Import from both consumers.

**Status:** [x] Created `lib/redis.ts` with `getRedis()` lazy singleton. Updated `search-cache.ts` and `rate-limit.ts` to import from shared module. Eliminates duplicate Upstash client creation.

---

### 69. Enforce Narrative Quality Threshold
**Priority:** Medium | **Effort:** Small | **Category:** ML/Data Quality

Narrative scoring is fire-and-forget — low-quality narratives (score <60) are accepted without feedback. The LLM generates feedback text that could guide reporters to improve their submissions.

**Fix:** After scoring completes, store feedback text alongside score. On report detail, show feedback if score <60. Optionally block submission (configurable threshold via env var `NARRATIVE_MIN_SCORE`).

**Status:** [x] Added `narrativeFeedback` column to Report model. Fire-and-forget scoring now stores both score and feedback. Report detail page shows feedback in muted callout when score < 60. Submit endpoint checks `NARRATIVE_MIN_SCORE` env var — if set and score is below threshold, returns 422 with guidance to improve. Disabled by default (threshold = 0).

---

### 70. Cron Job & Outbox Processor Tests
**Priority:** High | **Effort:** Medium | **Category:** Testing

Zero test coverage on background reliability infrastructure:
- `process-outbox`: exponential backoff, retry exhaustion, cleanup of old entries
- `trial-expiring`: query logic, notification creation
- `stale-drafts`: draft age calculation, batch limits
- `cleanup-evidence`: orphan detection, safety caps

**Fix:** Create test files for each cron handler with mocked Prisma and fetch.

**Status:** [x] Created `apps/web/src/__tests__/cron-jobs.test.ts` with 39 tests covering all 6 cron handlers (process-outbox, trial-expiring, stale-drafts, refresh-views, cleanup-evidence, suspicious-entities). Tests cover auth, processing logic, exponential backoff, batch limits, and error handling.

---

### 71. Remove or Adopt withRLS()
**Priority:** Medium | **Effort:** Small | **Category:** Cleanup/Security

`withRLS()` in `lib/db.ts` and associated SQL policies in `002_rls_policies.sql` exist but are never called from any route. All data access relies on application-level guards (`withAuth`, `withVerifiedOrg`). This creates confusion about the security model.

**Fix:** Either adopt RLS in multi-tenant routes (reports, principals, evidence — wrap queries in `withRLS(user, ...)`) or remove the function and SQL policies to avoid false sense of security.

**Status:** [x] Removed `withRLS()` function from `lib/db.ts`. All data access security is handled by the application-level guard chain (`withAuth` → `withVerifiedOrg` → `withActiveSubscription` → `withRoles`). SQL policies in `002_rls_policies.sql` retained for reference but are not applied in production.

---

### 72. Response Time Monitoring Middleware
**Priority:** Medium | **Effort:** Small | **Category:** Observability

No request duration tracking. Can't identify slow routes, regressions, or P95 latency. Only the `refresh-views` cron tracks execution time.

**Fix:** Add Next.js middleware or wrapper that logs `{ route, method, status, durationMs }` for every API request. Flag requests >1s as warnings.

**Status:** [x] Added timing to `withAuth()` guard in `lib/api.ts`. All authenticated API routes now: (1) set `X-Response-Time` header on every response, (2) log structured warning via `createLogger` for requests exceeding 1000ms threshold. Zero route file changes — timing is automatic for all routes using the guard chain.

---

### 73. Dead Code Cleanup (Unused Enums & Endpoint)
**Priority:** Low | **Effort:** Tiny | **Category:** Cleanup

Dead code identified:
- 6 unused `EventType` values: `voluntary_surrender`, `indemnity_demand`, `material_misrepresentation`, `regulatory_action`, `claim_filed`, `settlement`
- `api_client` role in `UserRole` (no API key auth system)
- `OrgVerificationStatus.suspended` (no admin workflow to set it)
- `/api/v1/principals/resolve` endpoint (duplicates logic in report creation)

**Fix:** Remove unused enum values and dead endpoint, or add UI/workflows for them. Removing is preferred for items with no planned implementation.

**Status:** [x] Deleted `/api/v1/principals/resolve` endpoint and `ResolvePrincipalSchema` from shared package. Unused Prisma enum values (`api_client`, `suspended`, 6 EventType values) retained — removing Postgres enum values requires a complex migration (no `ALTER TYPE ... DROP VALUE` in Postgres) and they're harmless in place.

---

### 74. ML Threshold Auto-Tuning from Feedback
**Priority:** Low | **Effort:** Medium | **Category:** ML

`PrincipalMatchFeedback` table collects confirm/reject data but it's only surfaced in admin analytics. Once 500+ entries exist, logistic regression on `(matchTier, matchScore, signalCount, stateMatch) → confirmed` could derive optimal per-tier thresholds, replacing hardcoded `MATCH_THRESHOLD_*` constants.

**Note:** Renamed from old item 46. Prerequisites: production usage generating feedback data.

**Status:** [~] Deferred — requires 500+ production feedback entries before implementation is meaningful.

---

### 75. Admin Webhook Outbox Viewer
**Priority:** Medium | **Effort:** Small | **Category:** Observability

Failed webhook notifications (`WebhookOutbox` entries with status `failed`) have no admin UI. `lastError` field stores the failure reason but admins can't view or retry.

**Fix:** Create `GET /admin/webhooks` endpoint (platform admin only) listing failed/pending entries. Add `/admin/webhooks` page with retry button and error display.

**Status:** [x] Created `GET /api/v1/admin/webhooks` (platform admin only) with status filter and pagination. Admin UI at `/app/admin/webhooks` shows outbox entries with color-coded status badges, error details, and delivery timestamps. Added "Webhooks" to admin nav.

---

### 76. Evidence Retention Policy Enforcement
**Priority:** Low | **Effort:** Medium | **Category:** Compliance/Storage

Evidence from reports older than 7 years (matching the display window) has no cleanup policy. Quarantined files have no retention limit. Storage grows unbounded.

**Fix:** Add cron job enforcing 7-year evidence retention. Delete evidence attachments + storage files for reports with `eventDate` > 7 years ago. Separate retention for quarantined files (30 days).

**Status:** [x] Created `cron/retention-policy/route.ts` with two policies: (1) delete evidence from reports older than 7 years (`REPORT_DISPLAY_WINDOW_YEARS`), (2) delete quarantined evidence older than 30 days. Both delete from Supabase Storage + DB record. Batch limit 100 per policy. Audit log entry on deletion. Added to `vercel.json` on weekly schedule (Sunday 4 AM UTC).

---

### 77. Suspicious Entity Notification Integration
**Priority:** Low | **Effort:** Tiny | **Category:** Cleanup

`suspicious-entities` cron writes directly to `webhookOutbox` with event type `suspicious_entity`, bypassing the typed `sendNotification()` helper in `lib/notify.ts`. The env var `N8N_NOTIFY_SUSPICIOUS_ENTITY_URL` is not in `WEBHOOK_ENV_MAP`.

**Fix:** Add `suspicious_entity` to `NotificationEvent` type and `WEBHOOK_ENV_MAP`. Refactor cron to use `sendNotification()`.

**Status:** [x] Added `suspicious_entity` to `NotificationEvent` union type and `WEBHOOK_ENV_MAP` in `lib/notify.ts`. Refactored `suspicious-entities` cron to use `sendNotification()` instead of direct `prisma.webhookOutbox.create()` calls.
