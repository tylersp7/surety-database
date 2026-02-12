# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**Surety Bond Default Reporting System** — a paywalled, verified-access exchange where surety companies and bond agents can report substantiated bond events (paid claims, defaults, cancellations for cause, unreimbursed losses) and search principal (contractor/business) history before issuing new bonds. Analogous to LexisNexis C.L.U.E. for insurance, but for the surety industry.

## Project Status

Pre-implementation / planning phase. The `docs/` folder contains:
- `Surety Project Notes.md` — comprehensive implementation spec covering data model, API surface, Prisma schema, RLS policies, principal matching algorithm, and phased delivery plan
- `Surety Bond Default Reporting System_ Concept and Implementation.pdf` — concept paper covering industry need, scope, access control, and implementation approach

**Read `docs/Surety Project Notes.md` before making any architectural decisions.** It is the authoritative spec.

## Planned Stack

- **Frontend:** Next.js (TypeScript)
- **Backend API:** TypeScript (Fastify or NestJS), server-only DB access (no direct client-to-DB)
- **Database:** PostgreSQL (Supabase or RDS) with `pgcrypto` and `pg_trgm` extensions
- **ORM:** Prisma
- **Auth:** Clerk (MVP) or Auth0/Cognito — must enforce MFA; keep OIDC/JWT-standard for swappability
- **Storage:** S3/Supabase Storage for evidence attachments (private buckets, signed URLs, SSE-KMS)
- **Search:** Postgres full-text + trigram similarity (pg_trgm) for MVP; OpenSearch/Elastic later if needed
- **Optional:** Redis for rate limiting + BullMQ job queues

## Key Architecture Decisions

- **Server-only DB access** — clients talk to the API only, even with RLS enabled as defense-in-depth
- **Report publishing is a compliance workflow:** Draft → Pending Approval → Published
- **Org verification gates access** — manual verification queue initially (NPN for agencies, NAIC for carriers)
- **Data minimization** — no SSNs/DOB in MVP; use license numbers, business identifiers, EIN only as salted hash
- **Immutable audit trail** — all searches, views, and mutations logged; mirror to append-only/WORM storage
- **Version everything** — reports use append-only versioning, never hard-delete (use "retracted" status)
- **Monetary values stored as cents** (bigint) — `bond_amount_cents`, `claim_paid_cents`, `outstanding_balance_cents`

## Core Domain Entities

- **Organization** (carrier or agency) — verified before accessing data
- **User** — org-scoped, role-based (org_admin, reporter, underwriter, compliance, api_client)
- **Principal** — the contractor/business being reported on; has normalized name, aliases, identifiers
- **Report** — a bond event record tied to a principal and reporting org; statuses: draft/pending_approval/published/amended/retracted
- **Dispute** — submitted by principals to contest reports; append-only resolution

## Principal Matching (Critical Feature)

The matching algorithm defines product quality. Tiers:
1. **Deterministic:** exact license number match → score 1.00
2. **Strong:** exact normalized name + same state → score 0.92
3. **Fuzzy:** pg_trgm similarity ≥ 0.55 on `name_normalized` / `alias_normalized`, state match boosts +0.10

Name normalization: uppercase → `&` to `AND` → strip punctuation → remove entity suffixes (LLC, INC, CORP, etc.) → collapse whitespace. Never auto-merge principals without human confirmation.

## MVP Bond Types

Contract: performance, payment, bid. Commercial: license & permit, maintenance/warranty, supply.
(Bail/fidelity/court bonds are Phase 2.)

## MVP Reportable Events

`paid_claim`, `formal_default_takeover`, `cancellation_for_cause`, `unreimbursed_loss`

## RLS Context Variables

Policies use session variables set per-request by the API:
- `app.user_id`, `app.org_id`, `app.org_verified`, `app.user_role`

## Legal Sensitivity

This system handles reputation-affecting data. Key constraints:
- Only substantiated, factual events (no rumors or unverified allegations)
- Attestation required on submission
- Dispute mechanism for principals (FCRA-like safeguards)
- 7-year default display window; older events archived
- Strong contributor agreement and "we provide data, not underwriting guidance" disclaimer
