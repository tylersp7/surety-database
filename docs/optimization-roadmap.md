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

**Status:** [ ]

---

### 47. LLM Narrative Quality Scoring
**Priority:** Low | **Effort:** Medium | **Category:** ML/UX

Report `narrativeSummary` is free text with no quality validation. An LLM prompt could score completeness (0-100) based on: event timeline, parties involved, amounts, supporting evidence references. Block submission below threshold (e.g., 60).

**Status:** [ ]

---

### 48. Shell Company Detection via Associate Graph
**Priority:** Low | **Effort:** Large | **Category:** ML/Fraud Detection

Use community detection (Louvain algorithm) on the associate graph to find clusters of principals sharing the same officers/registered agents. Surfaces evasion tactics where contractors create new LLCs under the same ownership after defaults.

**Status:** [ ]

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
