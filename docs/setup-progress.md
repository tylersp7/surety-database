# Setup & Deployment Progress

**Last updated:** 2026-02-13

---

## Phase A: Local Dev & Deploy

| # | Task | Status | Notes |
|---|------|--------|-------|
| 1 | Database migrations | Done | All 12 tables, RLS, materialized views, pgvector via Supabase pooler |
| 2 | .env loading (monorepo) | Done | prisma.config.ts loads from root; symlink at apps/web/.env |
| 3 | Clerk credentials (local) | Done | pk_test + sk_test keys configured |
| 4 | Upstash Redis credentials | Done | REST URL + token configured; fixed URL format (HTTPS, not redis://) |
| 5 | NEXT_PUBLIC_APP_URL | Done | Set to http://localhost:3000 for local dev |
| 6 | CRON_SECRET | Done | Generated via openssl rand -hex 32 |
| 7 | SUPABASE_SERVICE_ROLE_KEY | Done | Added from Supabase Dashboard |
| 8 | Local dev smoke test | Done | Health OK, auth guards working, DB connected via adapter |
| 9 | Commit all changes | Pending | Phase 2/3 work + setup fixes |
| 10 | First Vercel deployment | Pending | Push to GitHub, connect project, set env vars |

## Phase B: External Service Wiring

| # | Task | Status | Notes |
|---|------|--------|-------|
| 11 | Supabase Storage bucket | Pending | Create private 'evidence' bucket |
| 12 | Clerk webhook | Pending | user.created/user.updated → /api/v1/webhooks/clerk |
| 13 | Stripe account + products | Pending | Create starter/professional/enterprise price IDs |
| 14 | Stripe webhook | Pending | checkout.session.completed, subscription.*, invoice.payment_failed |
| 15 | PLATFORM_ADMIN_IDS | Pending | Set to your Clerk user ID after first sign-in |

## Phase C: Production Readiness

| # | Task | Status | Notes |
|---|------|--------|-------|
| 16 | End-to-end smoke test | Pending | Full flow: signup → verify → report → search |
| 17 | Vercel cron configuration | Pending | vercel.json has outbox cron (1/min); needs Pro plan |
| 18 | Custom domain | Pending | Optional: point domain at Vercel |
| 19 | Error monitoring (Sentry) | Pending | Optional: add @sentry/nextjs |
| 20 | n8n notification workflows | Pending | Optional: dispute/approval/trial alerts |

---

## Environment Variables Status

| Variable | Local | Vercel | Notes |
|----------|-------|--------|-------|
| DATABASE_URL | Set (pooler) | Needed | Use session pooler URL |
| NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY | Set | Set | |
| CLERK_SECRET_KEY | Set | Set | |
| CLERK_WEBHOOK_SECRET | Placeholder | Needed | Set after Clerk webhook creation |
| SUPABASE_URL | Set | Needed | |
| SUPABASE_SERVICE_ROLE_KEY | Placeholder | Needed | |
| STRIPE_SECRET_KEY | Placeholder | Needed | Set after Stripe setup |
| STRIPE_WEBHOOK_SECRET | Placeholder | Needed | Set after Stripe webhook creation |
| NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY | Placeholder | Needed | |
| UPSTASH_REDIS_REST_URL | Set | Optional | Graceful degradation |
| UPSTASH_REDIS_REST_TOKEN | Set | Optional | |
| NEXT_PUBLIC_APP_URL | localhost:3000 | Set to domain | |
| PLATFORM_ADMIN_IDS | Placeholder | Optional | Set after first user created |
| CRON_SECRET | Set | Needed | Same value in Vercel |
| N8N_* | Placeholder | Optional | All 7 n8n vars |

---

## Gotchas Discovered

1. **Supabase IPv6-only**: Direct DB host (`db.<ref>.supabase.co`) is IPv6-only. Use session pooler URL (`aws-0-<region>.pooler.supabase.com:5432`) for IPv4 access.
2. **Password URL-encoding**: Special characters in DB password (`@`, `$`, `^`, `*`, `%`) must be percent-encoded in the connection string.
3. **Upstash URL format**: `@upstash/ratelimit` needs the HTTPS REST URL (`https://...upstash.io`), not the Redis protocol URL (`redis://...`).
4. **Monorepo .env loading**: Prisma's `dotenv/config` loads from CWD. Fixed prisma.config.ts to use `path.resolve(__dirname, '../../../.env')`. Next.js gets it via symlink.
5. **Prisma 7 --skip-generate**: Flag was renamed/removed in Prisma 7. Just use `prisma db push` without it.
6. **Prisma 7 runtime adapter required**: `url` removed from schema.prisma AND constructor (`datasourceUrl`, `datasources` both removed). Must use `@prisma/adapter-pg` with `PrismaPg({ connectionString })` passed to `new PrismaClient({ adapter })`.
7. **Prisma 7 CLI vs Runtime split**: `prisma.config.ts` handles CLI tools (generate, push, migrate). Runtime PrismaClient uses the adapter for DB connections. They're independent.
