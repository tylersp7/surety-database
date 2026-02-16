# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**Surety Bond Default Reporting System** — a paywalled, verified-access exchange where surety companies and bond agents can report substantiated bond events (paid claims, defaults, cancellations for cause, unreimbursed losses) and search principal (contractor/business) history before issuing new bonds. Analogous to LexisNexis C.L.U.E. for insurance, but for the surety industry.

## Architecture

- **Monorepo:** pnpm workspaces + Turborepo (`apps/web` + `packages/shared`)
- **Frontend + API:** Next.js 16 App Router with Route Handlers (NOT a separate backend)
- **Database:** PostgreSQL via Supabase with `pgcrypto`, `pg_trgm` extensions
- **ORM:** Prisma 7 (`prisma.config.ts` for connection URLs, NOT in schema.prisma)
- **Auth:** Clerk (`@clerk/nextjs` — JWT sessions, webhook for user sync)
- **Billing:** Stripe (checkout sessions, customer portal, webhooks)
- **Storage:** Supabase Storage (private buckets, signed URLs for evidence)
- **Rate Limiting:** Upstash Redis (optional — gracefully skipped if not set)
- **Notifications:** n8n webhooks (optional — features degrade gracefully)
- **Hosting:** Vercel (frontend + API) + Supabase (Postgres + Storage)

## Build & Dev Commands

```bash
# From repo root:
pnpm dev                         # Dev server (both packages)
pnpm build                       # Production build (shared → web)
pnpm test                        # Run all tests via turbo
pnpm lint                        # Lint all packages

# From apps/web/:
npx tsc --noEmit                 # Type check
npx prisma generate              # Generate Prisma client
npx prisma validate              # Validate schema
npx vitest run                   # Run web tests only

# From packages/shared/:
npx vitest run                   # Run shared tests only

# Database (from root):
pnpm db:generate                 # prisma generate
pnpm db:migrate                  # prisma migrate dev
pnpm db:push                     # prisma db push
pnpm db:studio                   # prisma studio
```

## Key Patterns

### API Guard Chain (composable HOFs)
```
withAuth() → withVerifiedOrg() → withActiveSubscription() → withRoles(...)
```
Each wraps the next, extracting auth context and returning 401/403 as needed. Defined in `apps/web/src/lib/auth.ts`.

### Shared Package (`@surety/shared`)
- Enums as `as const` objects (not TypeScript enums)
- Zod schemas for request validation (CreateReportSchema, SearchPrincipalsSchema, MatchFeedbackSchema, etc.)
- Utility functions (normalizePrincipalName, pagination)
- Referenced via `workspace:*` protocol

### Row-Level Security
`withRLS()` in `lib/db.ts` sets Postgres session variables (`app.user_id`, `app.org_id`, etc.) per-transaction.

### Audit Logging
`logAudit()` in `lib/audit.ts` — fire-and-forget entries with WORM mirroring to Supabase Storage.

### Structured Logging
`createLogger()` in `lib/logger.ts` — JSON output with scope, request ID from `x-vercel-id`, and structured metadata.

### Rate Limiting
`createRateLimit()` in `lib/rate-limit.ts` — Upstash Redis sliding window. Used for org-based (search) and IP-based (disputes) limits. Gracefully no-ops if Redis not configured.

### Notifications
`fireNotification()` in `lib/notify.ts` — fire-and-forget n8n webhook calls for events like dispute filed, report approved, trial expiring.

### BigInt Serialization
`serializeReport()` in `lib/serialize.ts` — converts Prisma BigInt monetary fields to plain numbers for JSON responses.

### FEIN Validation
`validateFein()` in `lib/fein-provider.ts` — optional external FEIN validation with provider abstraction (EINSearch, TaxIdPro). Results cached in `fein_validation_cache` table (90-day TTL). Gracefully returns null if no provider configured.

## File Locations

| What | Where |
|------|-------|
| Prisma schema | `apps/web/prisma/schema.prisma` |
| Prisma config | `apps/web/prisma/prisma.config.ts` |
| RLS policies SQL | `apps/web/prisma/sql/002_rls_policies.sql` |
| Materialized views | `apps/web/prisma/sql/003_materialized_views.sql` |
| API routes | `apps/web/src/app/api/v1/` |
| Auth guards | `apps/web/src/lib/auth.ts` |
| DB/RLS wrapper | `apps/web/src/lib/db.ts` |
| Shared package | `packages/shared/src/` |
| Tests (shared) | `packages/shared/src/__tests__/` |
| Tests (web) | `apps/web/src/__tests__/` |
| Optimization roadmap | `docs/optimization-roadmap.md` |

## API Routes

| Endpoint | Methods | Guards |
|----------|---------|--------|
| `/api/v1/orgs/signup` | POST | Clerk session only |
| `/api/v1/orgs/me` | GET | withAuth |
| `/api/v1/orgs/me/verify` | POST | withAuth, withVerifiedOrg off |
| `/api/v1/reports` | GET, POST | withAuth (+ subscription + roles on POST) |
| `/api/v1/reports/[id]` | GET, PUT | withAuth |
| `/api/v1/reports/[id]/submit` | POST | withAuth, subscription, roles |
| `/api/v1/reports/[id]/approve` | POST | withAuth, verifiedOrg, roles |
| `/api/v1/reports/[id]/evidence/*` | POST | withAuth, subscription |
| `/api/v1/search/principals` | GET | withAuth, verifiedOrg, subscription |
| `/api/v1/search/principals/feedback` | POST | withAuth |
| `/api/v1/fein/lookup` | POST | withAuth, verifiedOrg, subscription |
| `/api/v1/disputes` | GET, POST | withAuth (+ IP rate limit on POST) |
| `/api/v1/billing/checkout` | POST | withAuth |
| `/api/v1/admin/principals/duplicates` | GET, POST | platform admin only |
| `/api/v1/admin/fein-validations` | GET | platform admin only |
| `/api/v1/admin/webhooks` | GET | platform admin only |
| `/api/v1/admin/alerts` | GET | platform admin only |
| `/api/v1/admin/cron-logs` | GET | platform admin only |
| `/api/v1/health` | GET | none (includes DB check) |
| `/api/v1/webhooks/clerk` | POST | Svix signature |
| `/api/v1/webhooks/stripe` | POST | Stripe signature |
| `/api/v1/webhooks/scan-result` | POST | n8n shared secret |

## Prisma 7 Gotchas

- `url` MUST go in `prisma/prisma.config.ts`, NOT in schema.prisma
- `directUrl` is NOT supported in Prisma 7 (removed from both schema and config)
- `import type { Prisma } from "@prisma/client"` does NOT work — use `JSON.parse(JSON.stringify(...))` for JSON casts
- Build script: `"prisma generate && next build"` (Vercel won't auto-generate)
- Run `npx prisma validate` from `apps/web/` directory

## Next.js 16 Gotchas

- Route handler `params` are `Promise<...>` — must `await params` before destructuring
- Security headers configured in `next.config.ts` via `headers()` async function

## Environment Variables

All env vars are documented in `.env.example`. Required for Vercel:
- **Required:** DATABASE_URL, CLERK keys, SUPABASE_URL + SERVICE_ROLE_KEY, STRIPE keys, NEXT_PUBLIC_APP_URL
- **Optional (graceful degradation):** UPSTASH_REDIS_*, N8N_*, PLATFORM_ADMIN_IDS, ANTHROPIC_API_KEY, NARRATIVE_MIN_SCORE, FEIN_PROVIDER, EINSEARCH_API_KEY, TAXIDPRO_API_KEY, FEIN_CACHE_DAYS

## Legal Sensitivity

This system handles reputation-affecting data. Key constraints:
- Only substantiated, factual events (attestation required on submission)
- Dispute mechanism for principals (FCRA-like safeguards)
- 7-year default display window; older events archived
- Immutable audit trail with WORM mirroring
- "We provide data, not underwriting guidance" disclaimer
