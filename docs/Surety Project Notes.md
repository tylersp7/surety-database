Below is a practical implementation spec you can start building from. It’s written as an MVP-first plan that still leaves room for the “real world” stuff (verification, disputes, audit trails, legal risk).

## **Product goal**

Create a paywalled, verified-access exchange where surety companies and bond agents can:

1. **Report** substantiated bond events (paid claims, formal defaults, cancellations for cause, unreimbursed losses).  
2. **Search** for principals (contractors / businesses / individuals) before issuing a new bond.  
3. **Review** standardized “bond history” results with enough detail to underwrite, without exposing unnecessary sensitive data.

## **Target users and roles**

**Organizations**

* Surety carrier (underwriter org)  
* Bond agency / producer (agent org)  
* Platform admin (your company)

**User roles**

* Org Admin: manages org profile, billing, user invites, API keys  
* Reporter: can create/update reports for their org  
* Underwriter/Searcher: can query and view results  
* Compliance Officer: can view audit logs, handle disputes for their org  
* Platform Moderator (optional later): reviews edge cases, abuse reports

## **MVP scope**

### **In MVP, support these bond types**

* Contract: performance, payment, bid  
* Commercial: license & permit, maintenance/warranty, supply  
  (Leave bail/fidelity/court as Phase 2 modules due to different workflows and sensitivity.)

### **Reportable events (MVP)**

* **Paid claim** (surety paid out)  
* **Formal default / takeover** (surety declared default, arranged completion)  
* **Cancellation for cause** (material misrep / non-cooperation / fraud indicators)  
* **Unreimbursed loss** (principal failed to indemnify / outstanding balance)

### **What MVP does NOT do**

* Public access  
* “Rumor” reporting or unverified allegations  
* Automated decisioning (“decline this contractor”); you provide data, not underwriting guidance

## **Core workflows**

### **1\) Org onboarding and verification**

1. Org signs up and selects type: Carrier or Agency.  
2. Provide licensing identifiers:  
   * Producers: NPN (National Producer Number) and resident state license  
   * Carriers: NAIC company code (and/or state COA references)  
3. Platform verifies:  
   * Automated checks where possible (Phase 1 can be manual review if needed)  
4. Org activates subscription plan; adds users; enables MFA.

**MVP shortcut:** do verification manually with a queue. Automate later once you know the data sources and edge cases.

### **2\) Create report (submission)**

Reporter enters:

* Principal identity  
* Bond type \+ state  
* Event type \+ event date  
* Amounts (bond penal sum, claim paid, outstanding balance)  
* Reference info (bond number, internal claim ID)  
* Evidence (upload PDFs, letters, court filings, settlement statements; optional but recommended)  
* Attestation checkbox: “I attest this is accurate and based on internal records; I’m authorized to submit.”

System:

* Validates fields  
* Runs dedupe / matching (principal normalization \+ similarity)  
* Creates report with status:  
  * MVP: “Published immediately” OR “Published after org compliance review”  
  * Recommended: org-internal 2-step approval (Reporter submits; Org Admin/Compliance approves)

### **3\) Search (underwriting)**

Searcher inputs:

* Principal name \+ state  
* Optional: license number, EIN (hashed), address, DOB (only if truly needed; avoid in MVP)  
  System returns:  
* Matching principals (with confidence indicators)  
* Summary flags: counts by event type, most recent event date, total paid claims (range)  
* Click into a principal to see timeline entries and details, subject to access controls

### **4\) Dispute / correction**

Two tracks:

* **Contributor correction:** reporting org can update entries anytime; changes are versioned.  
* **Subject dispute:** principal can submit a dispute request (public form) that triggers:  
  * Identity verification (basic)  
  * Ticket created for platform \+ reporting org  
  * Reporting org can: amend, append resolution note, or reject with reason  
    MVP: keep this simple; disputes become “append-only notes” unless the reporting org changes the record.

### **5\) Audit and abuse prevention**

Log everything:

* Searches (who searched, when, query terms)  
* Record views  
* Report creations/updates  
* Exports/downloads  
  Add rate limiting and anomaly detection later.

## **Data model (minimal but solid)**

### **Entity: Organization**

* id, type (carrier/agency), legal\_name, dba, address  
* verification\_status (pending/verified/rejected)  
* identifiers: NPN, NAIC\_code, state\_licenses (array)  
* billing\_plan, status

### **Entity: User**

* id, org\_id, role, email, name  
* mfa\_enabled, status

### **Entity: Principal (the subject)**

* id  
* principal\_type (business/individual)  
* canonical\_name  
* aliases (array)  
* normalized fields:  
  * state\_of\_registration  
  * license\_numbers (array by state/type)  
  * ein\_hash (optional)  
  * address\_hashes (optional)  
* created\_at, updated\_at

### **Entity: Report (the event record)**

* id, principal\_id  
* reporting\_org\_id  
* bond\_type (enum)  
* event\_type (enum)  
* event\_date  
* state (jurisdiction)  
* bond\_amount (penal\_sum)  
* claim\_paid\_amount (optional)  
* outstanding\_balance\_amount (optional)  
* status (draft/pending\_approval/published/amended/retracted)  
* narrative\_summary (short, controlled length)  
* references:  
  * bond\_number (optional)  
  * internal\_claim\_id (optional)  
* created\_by, approved\_by  
* created\_at, updated\_at

### **Entity: EvidenceAttachment**

* id, report\_id  
* file\_url (private)  
* file\_type, checksum, uploaded\_by, uploaded\_at

### **Entity: ReportVersion**

* id, report\_id, diff\_json, version\_num, updated\_by, updated\_at

### **Entity: Dispute**

* id, report\_id (or principal\_id)  
* submitter\_name, submitter\_contact  
* relationship\_to\_principal  
* statement, attachments  
* status (open/under\_review/resolved/rejected)  
* resolution\_note, resolved\_at

### **Entity: AuditLog**

* id, org\_id, user\_id  
* action (search, view\_report, create\_report, update\_report, export)  
* metadata\_json  
* ip, user\_agent  
* created\_at

## **Matching and search strategy (important)**

In MVP:

* Use deterministic matching first:  
  * exact license number match  
  * exact canonical name \+ state  
* Then fuzzy matching:  
  * normalized name similarity (remove punctuation, LLC/Inc, etc.)  
  * address similarity (optional)  
    Return results grouped by “potential principal matches” with confidence.

Phase 2:

* Build a “principal identity graph” to link aliases, old names, related entities (careful; this can get legally sensitive).

## **Security and compliance requirements**

**Baseline**

* MFA required for all users  
* RBAC role checks everywhere  
* Encryption in transit and at rest  
* Private object storage for evidence with short-lived signed URLs  
* Least-privilege API keys for org integrations  
* Strong audit logs; immutable storage for logs if possible

**Data minimization**

* Avoid SSNs and DOB in MVP unless absolutely required. Prefer license numbers and business identifiers.  
* If you ever handle personal data, treat it like high sensitivity by default.

**Terms and legal**

* Strong contributor agreement: permitted use, attestations, prohibition on defamatory content, consequences for abuse  
* Clear “we provide reports; you decide underwriting” disclaimer  
* Retention policy: e.g., 7 years default display window; older events archived but not shown unless explicitly requested (configurable)  
* Dispute policy timeline and process documented

You’ll want a lawyer familiar with data exchange / underwriting / defamation risk to review your reporting and dispute framework.

## **System architecture (recommended)**

### **MVP architecture (fast, secure, scalable enough)**

* Frontend: Next.js (web app)  
* Backend API: Node.js (NestJS/Express) or similar  
* DB: Postgres  
* Search: Postgres full-text \+ trigram similarity (later add OpenSearch/Elastic if needed)  
* Auth: Auth0 / Cognito / Clerk (with MFA); or custom with OIDC  
* Storage: S3-compatible for evidence  
* Background jobs: queue for verification, notifications, exports (BullMQ/SQS)  
* Observability: structured logs \+ metrics \+ alerting

### **Key services/modules**

* Auth \+ Org verification module  
* Principal matching service  
* Reports service (CRUD \+ versioning \+ approval)  
* Search service (query \+ ranking \+ audit)  
* Dispute service (tickets \+ attachments \+ resolution notes)  
* Billing/subscriptions (Stripe)  
* Admin console (platform staff)

## **API surface (for future integrations)**

MVP can be web-only, but design your API now:

* `POST /reports` create report  
* `POST /reports/:id/approve`  
* `PATCH /reports/:id` amend report (creates new version)  
* `POST /search` principal search  
* `GET /principals/:id` principal profile \+ report timeline  
* `GET /reports/:id` report details  
* `POST /disputes` submit dispute  
* `GET /audit` org audit log access (role-gated)

## **UX screens to design first**

1. Marketing \+ “Request access” landing (even if paywalled)  
2. Org signup \+ verification upload  
3. Billing \+ plan selection  
4. Dashboard:  
   * Quick search  
   * “Recent reports”  
5. Search results:  
   * principal match list \+ summary flags  
6. Principal detail:  
   * timeline \+ filters by bond type/event type/state  
7. Create report:  
   * stepper form with validation  
8. Review/approve queue (org compliance)  
9. Disputes inbox (org compliance)  
10. Admin console (platform)

## **Phased delivery plan**

### **Phase 0: Validation (1–2 weeks of effort)**

* Interview 10–15 underwriters/agents; validate:  
  * What events matter?  
  * What identifiers they trust for matching?  
  * What they’re willing to contribute  
* Produce reporting schema v1 and terms outline

### **Phase 1: MVP (usable with pilot partners)**

* Verified org onboarding (manual ok)  
* Create/search/view reports  
* Approval workflow  
* Audit logs  
* Stripe billing  
* Minimal dispute intake (ticket \+ notes)

### **Phase 2: Scale and trust**

* Automated license verification  
* Better matching \+ alias management  
* API access \+ integrations  
* Advanced auditing \+ anomaly detection  
* Exportable “bond history report” PDF for internal use

### **Phase 3: Expansion**

* Add court/fidelity/bail modules if still desired  
* Analytics: frequency, recency weighting, risk indicators (careful with how you present this)  
* Data-sharing consortium governance tooling

## **“Definition of done” for MVP**

* A verified carrier can:  
  * Add users with MFA  
  * Submit a report, have it approved, and see it published  
  * Search a principal and retrieve the report  
  * View audit logs for their org  
* A verified agency can:  
  * Search and view results (possibly no reporting at first, depending on policy)  
* Dispute can be submitted and results in a trackable ticket  
* Evidence attachments are securely stored and access-controlled  
* Every search and record view is logged

---

If you want, tell me what stack you prefer (I know you like TypeScript, Postgres, Next.js, Supabase); I can turn the above into:

* a concrete database schema (tables \+ indexes),  
* a REST spec with request/response examples,  
* and a first-pass Next.js route map and component plan.

Your preferred stack is a good fit for this, with a couple security-driven tweaks. The main “nature of the content” concerns are: strict access control, immutable audit trails, attachment security, and minimizing legal exposure from inaccurate/unauthorized reporting. You can absolutely do this with **Next.js \+ TypeScript \+ Postgres \+ Supabase**, but I’d implement it like this:

## **Recommended stack**

### **Web \+ API**

* **Next.js (TypeScript)** for the web app  
* **Separate API service** (also TypeScript) for report/search logic:  
  * Option A (simple): Next.js Route Handlers (works for MVP)  
  * Option B (cleaner long-term): a dedicated API (NestJS / Fastify) deployed separately

Why separate? It makes security boundaries, rate limiting, and audit logging easier; it also avoids mixing UI sessions with API keys later.

### **Database**

* **Postgres** (Supabase Postgres is fine)  
* Use **Row Level Security (RLS)** heavily:  
  * every table is org-scoped (and principal-scoped where needed)  
  * reporters can only edit their own org’s reports  
  * all orgs can *read* published reports, but only through controlled views/policies

### **Auth**

* Supabase Auth can work, but for “verified industry exchange” I’d lean:  
  * **Auth0 or AWS Cognito** for MFA, enterprise SSO later, device/session controls  
  * Keep Supabase for DB/storage, not necessarily as your identity provider

MVP: Supabase Auth is acceptable if you enforce MFA and have good session hygiene; Cognito/Auth0 is a safer bet for regulated-ish workflows.

### **File storage for evidence**

* Store attachments in **S3 (or Supabase Storage backed by S3)**, but with rules:  
  * private buckets only  
  * access via **short-lived signed URLs**  
  * **per-file encryption at rest** (S3 SSE-KMS ideally)  
  * virus/malware scan on upload (simple lambda/worker)

### **Search**

* MVP: **Postgres full-text \+ pg\_trgm** for name similarity  
* Scale: add **OpenSearch/Elastic** only when you feel pain (lots of fuzzy matches, heavy query load)

### **Audit logging (important)**

* Write all audit events to Postgres, but also mirror to **append-only/WORM** storage:  
  * e.g., S3 bucket with Object Lock (or a managed audit log service)  
    This is huge for “who searched what” liability and for reassuring paying carriers.

---

## **What I’d change vs a default Supabase app**

### **1\) Do not let clients talk directly to the DB**

Even with RLS, for this product I strongly recommend:

* **Server-only DB access** via a service role  
* Client app talks to your API only

Reason: it gives you tighter control over searches, throttling, evidence access, logging, and prevents “creative querying” that bypasses intended UX.

### **2\) Treat “report publishing” like a compliance workflow**

Even in MVP, implement:

* Draft → Pending Approval → Published  
  This reduces bad submissions, improves legal defensibility, and makes carriers comfortable contributing data.

### **3\) Strong identity \+ org verification from day 1**

You’re building a closed exchange. You’ll want:

* manual verification queue at first  
* store licensing identifiers (NPN, NAIC, state licenses)  
* “Verified” status gates access to search results

### **4\) Data minimization**

Do not store SSNs/DOB in MVP. Use:

* business name \+ state  
* contractor license numbers  
* EIN only as a salted hash if needed

---

## **When I would recommend “better than Supabase”**

Supabase itself is fine technically, but if:

* you expect **very large carriers** to require enterprise controls, or  
* you need **strict regulatory posture** and customer audits

Then consider:

* **AWS-first**: RDS Postgres \+ Cognito \+ S3/KMS \+ CloudTrail-like audit posture  
  That’s “more enterprise-sellable” later, but slower for MVP.

A good compromise is:

* Start with **Supabase Postgres \+ S3/KMS \+ Auth0/Cognito**  
* Keep the codebase portable so moving Postgres later is not painful

---

## **Concrete “best version” of your stack for this product**

* Next.js (TS) web app  
* TS API service (Fastify/NestJS)  
* Postgres (Supabase or RDS)  
* Prisma ORM  
* Auth0 or Cognito (MFA required)  
* S3 \+ KMS for evidence  
* Postgres search (pg\_trgm) first  
* Immutable audit mirror to S3 Object Lock

---

If you want, I’ll generate the next artifacts in one go:

1. Postgres schema (tables \+ indexes \+ RLS policy outline)  
2. REST API spec with request/response examples  
3. Next.js route map \+ first-pass UI component plan  
4. Minimal threat model checklist (the top 15 things you must not forget)

## **1\) Postgres schema, indexes, and RLS outline**

### **Guiding principles**

* **Server-only DB access** (service role). Clients never query DB directly.  
* Every row is scoped by `org_id` and access is enforced by RLS plus API checks.  
* **Published reports are readable by all verified orgs**; drafts are only visible to the reporting org.  
* **Version everything**; never hard-delete, prefer “retracted” states.

### **Tables**

\-- Enable helpful extensions  
create extension if not exists pgcrypto;  
create extension if not exists pg\_trgm;

\-- Enumerations  
create type org\_type as enum ('carrier','agency');  
create type org\_verification\_status as enum ('pending','verified','rejected','suspended');  
create type user\_role as enum ('org\_admin','reporter','underwriter','compliance','api\_client');  
create type principal\_type as enum ('business','individual');  
create type bond\_type as enum (  
  'contract\_performance','contract\_payment','contract\_bid',  
  'commercial\_license\_permit','commercial\_maintenance\_warranty','commercial\_supply'  
);  
create type event\_type as enum ('paid\_claim','formal\_default\_takeover','cancellation\_for\_cause','unreimbursed\_loss');  
create type report\_status as enum ('draft','pending\_approval','published','amended','retracted');  
create type dispute\_status as enum ('open','under\_review','resolved','rejected');  
create type audit\_action as enum (  
  'search','view\_principal','view\_report','create\_report','update\_report',  
  'submit\_for\_approval','approve\_report','retract\_report','export',  
  'create\_dispute','update\_dispute','download\_evidence','login','logout'  
);

\-- Organizations  
create table organizations (  
  id uuid primary key default gen\_random\_uuid(),  
  org\_type org\_type not null,  
  legal\_name text not null,  
  dba\_name text,  
  address1 text,  
  address2 text,  
  city text,  
  state text,  
  zip text,  
  verification\_status org\_verification\_status not null default 'pending',  
  verification\_notes text,  
  naic\_code text,               \-- carriers  
  npn text,                     \-- agencies/producers  
  created\_at timestamptz not null default now(),  
  updated\_at timestamptz not null default now()  
);

create index organizations\_status\_idx on organizations (verification\_status);

\-- Users (application-level users; you can map these to Auth0/Cognito subject IDs)  
create table users (  
  id uuid primary key default gen\_random\_uuid(),  
  org\_id uuid not null references organizations(id),  
  auth\_subject text not null unique,    \-- sub from Auth0/Cognito  
  email text not null,  
  full\_name text,  
  role user\_role not null,  
  is\_active boolean not null default true,  
  mfa\_enforced boolean not null default true,  
  created\_at timestamptz not null default now(),  
  updated\_at timestamptz not null default now()  
);

create index users\_org\_idx on users (org\_id);  
create index users\_auth\_subject\_idx on users (auth\_subject);

\-- Principal identity  
create table principals (  
  id uuid primary key default gen\_random\_uuid(),  
  principal\_type principal\_type not null,  
  canonical\_name text not null,  
  name\_normalized text not null,         \-- precomputed normalized name  
  state text,                            \-- state of primary operation/registration  
  created\_at timestamptz not null default now(),  
  updated\_at timestamptz not null default now()  
);

\-- For fuzzy search  
create index principals\_name\_trgm\_idx on principals using gin (name\_normalized gin\_trgm\_ops);  
create index principals\_state\_idx on principals (state);

\-- Principal identifiers (license numbers, EIN hash, etc.)  
create table principal\_identifiers (  
  id uuid primary key default gen\_random\_uuid(),  
  principal\_id uuid not null references principals(id) on delete cascade,  
  id\_type text not null,                 \-- 'contractor\_license','ein\_hash','bond\_principal\_id'  
  id\_value text not null,  
  id\_state text,                         \-- if applicable  
  created\_at timestamptz not null default now()  
);

create index principal\_identifiers\_lookup\_idx  
  on principal\_identifiers (id\_type, id\_value, id\_state);

\-- Aliases (DBA names, old names, common variants)  
create table principal\_aliases (  
  id uuid primary key default gen\_random\_uuid(),  
  principal\_id uuid not null references principals(id) on delete cascade,  
  alias text not null,  
  alias\_normalized text not null,  
  created\_at timestamptz not null default now()  
);

create index principal\_aliases\_trgm\_idx on principal\_aliases using gin (alias\_normalized gin\_trgm\_ops);

\-- Reports (the core shared data)  
create table reports (  
  id uuid primary key default gen\_random\_uuid(),  
  principal\_id uuid not null references principals(id),  
  reporting\_org\_id uuid not null references organizations(id),  
  bond\_type bond\_type not null,  
  event\_type event\_type not null,  
  jurisdiction\_state text not null,  
  event\_date date not null,  
  bond\_amount\_cents bigint,  
  claim\_paid\_cents bigint,  
  outstanding\_balance\_cents bigint,  
  narrative\_summary text,               \-- keep short; enforce length in API  
  bond\_number text,  
  internal\_claim\_id text,  
  status report\_status not null default 'draft',  
  submitted\_by uuid references users(id),  
  approved\_by uuid references users(id),  
  published\_at timestamptz,  
  retracted\_at timestamptz,  
  created\_at timestamptz not null default now(),  
  updated\_at timestamptz not null default now()  
);

create index reports\_principal\_idx on reports (principal\_id);  
create index reports\_reporting\_org\_idx on reports (reporting\_org\_id);  
create index reports\_status\_idx on reports (status);  
create index reports\_event\_date\_idx on reports (event\_date);

\-- Versions (append-only changes)  
create table report\_versions (  
  id uuid primary key default gen\_random\_uuid(),  
  report\_id uuid not null references reports(id) on delete cascade,  
  version\_num int not null,  
  changed\_by uuid references users(id),  
  change\_summary text,  
  snapshot\_json jsonb not null,          \-- entire report snapshot after change  
  created\_at timestamptz not null default now(),  
  unique (report\_id, version\_num)  
);

create index report\_versions\_report\_idx on report\_versions (report\_id);

\-- Evidence attachments  
create table evidence\_attachments (  
  id uuid primary key default gen\_random\_uuid(),  
  report\_id uuid not null references reports(id) on delete cascade,  
  storage\_key text not null,             \-- S3 key  
  filename text not null,  
  mime\_type text,  
  sha256 text,  
  uploaded\_by uuid references users(id),  
  uploaded\_at timestamptz not null default now()  
);

create index evidence\_report\_idx on evidence\_attachments (report\_id);

\-- Disputes (submitted by subjects or their reps)  
create table disputes (  
  id uuid primary key default gen\_random\_uuid(),  
  report\_id uuid references reports(id),  
  principal\_id uuid references principals(id),  
  submitter\_name text not null,  
  submitter\_email text not null,  
  relationship\_to\_principal text,  
  statement text not null,  
  status dispute\_status not null default 'open',  
  resolution\_note text,  
  created\_at timestamptz not null default now(),  
  updated\_at timestamptz not null default now()  
);

create index disputes\_report\_idx on disputes (report\_id);  
create index disputes\_status\_idx on disputes (status);

\-- Audit log (write-heavy; consider partitioning later)  
create table audit\_logs (  
  id uuid primary key default gen\_random\_uuid(),  
  org\_id uuid references organizations(id),  
  user\_id uuid references users(id),  
  action audit\_action not null,  
  metadata jsonb,  
  ip inet,  
  user\_agent text,  
  created\_at timestamptz not null default now()  
);

create index audit\_logs\_org\_time\_idx on audit\_logs (org\_id, created\_at desc);  
create index audit\_logs\_action\_time\_idx on audit\_logs (action, created\_at desc);

### **RLS outline (high-level)**

If you keep server-only DB access, RLS becomes a defense-in-depth layer. Still worth doing.

* `organizations`, `users`: only platform admins and org admins can read/update their org records.  
* `reports`:  
  * Reporting org can read all statuses for their own reports.  
  * Other verified orgs can read only `status in ('published','amended')`.  
  * Only reporting org can update; updates create a new `report_versions` row.  
* `report_versions`, `evidence_attachments`: same visibility as the parent report.  
* `audit_logs`: org sees their own logs only.  
* `disputes`: platform sees all; reporting org sees disputes tied to their reports; other orgs cannot.

Implementation detail: in RLS policies, use a session variable like `app.user_id` and `app.org_id` set by the API on each request, or rely on JWT claims if you ever allow direct DB access.

---

## **2\) REST API spec with request and response examples**

### **Auth model**

* User signs in via Auth0/Cognito.  
* API receives JWT; maps `sub` to `users.auth_subject`.  
* API enforces:  
  * `organizations.verification_status = verified`  
  * `users.is_active = true`  
  * role-based permissions  
* Every endpoint writes an `audit_logs` event.

### **Endpoints**

#### **Orgs and users**

* `POST /v1/orgs/signup` (public; creates org in pending state)  
* `POST /v1/orgs/verify/submit` (upload docs; sets pending review)  
* `GET /v1/orgs/me`  
* `POST /v1/orgs/me/users` (org\_admin only)  
* `PATCH /v1/orgs/me/users/{userId}`

#### **Principals**

* `POST /v1/principals/resolve` (server-side matching or create)  
* `GET /v1/principals/{principalId}`

#### **Search**

* `POST /v1/search/principals`  
* `POST /v1/search/reports` (optional; usually search principal then view)

Example: `POST /v1/search/principals`

{  
  "query": "Acme Plumbing LLC",  
  "state": "CO",  
  "licenseNumber": "CL-123456",  
  "limit": 10  
}

Response:

{  
  "results": \[  
    {  
      "principalId": "7e0f2b0a-6e4a-4c5c-9c3a-7c6d4d0e6f1a",  
      "canonicalName": "ACME PLUMBING LLC",  
      "state": "CO",  
      "matchConfidence": 0.94,  
      "summary": {  
        "totalReports": 2,  
        "paidClaimCount": 1,  
        "defaultCount": 0,  
        "mostRecentEventDate": "2024-07-15"  
      }  
    }  
  \],  
  "warnings": \[  
    "Results may include similar names.  Confirm license number when available."  
  \]  
}

#### **Reports**

* `POST /v1/reports` (reporter; creates draft)  
* `POST /v1/reports/{id}/submit` (reporter; draft → pending\_approval)  
* `POST /v1/reports/{id}/approve` (compliance or org\_admin; pending\_approval → published)  
* `PATCH /v1/reports/{id}` (reporter; creates amended version; status becomes amended or published based on policy)  
* `POST /v1/reports/{id}/retract` (compliance; sets retracted with reason)  
* `GET /v1/reports/{id}` (visibility rules apply)

Example: `POST /v1/reports`

{  
  "principal": {  
    "canonicalName": "ACME PLUMBING LLC",  
    "state": "CO",  
    "identifiers": \[  
      { "type": "contractor\_license", "value": "CL-123456", "state": "CO" }  
    \],  
    "aliases": \["Acme Plumbing"\]  
  },  
  "bondType": "contract\_performance",  
  "eventType": "paid\_claim",  
  "jurisdictionState": "CO",  
  "eventDate": "2024-07-15",  
  "bondAmountCents": 5000000,  
  "claimPaidCents": 250000,  
  "outstandingBalanceCents": 0,  
  "narrativeSummary": "Performance bond claim paid due to contractor default on municipal project.",  
  "bondNumber": "PB-998877",  
  "internalClaimId": "CLM-2024-00421"  
}

Response:

{  
  "reportId": "b51b8cf1-3ef1-4e2d-8c2a-2a1c1d2f8b24",  
  "status": "draft",  
  "principalId": "7e0f2b0a-6e4a-4c5c-9c3a-7c6d4d0e6f1a"  
}

#### **Evidence uploads**

Recommended flow: API issues a signed upload URL.

* `POST /v1/reports/{id}/evidence/upload-url`

Request:

{ "filename": "claim\_letter.pdf", "mimeType": "application/pdf" }

Response:

{  
  "uploadUrl": "https://s3...signed",  
  "storageKey": "evidence/org/..../claim\_letter.pdf"  
}

Then client uploads directly to S3; afterwards call:

* `POST /v1/reports/{id}/evidence/confirm`

{  
  "storageKey": "evidence/org/.../claim\_letter.pdf",  
  "sha256": "abc123..."  
}

API writes `evidence_attachments` row and audits `download_evidence` only when later accessed.

#### **Disputes**

* `POST /v1/disputes` (public form, rate limited, captcha)  
* `GET /v1/disputes/inbox` (compliance; disputes for their org’s reports)  
* `PATCH /v1/disputes/{id}` (compliance; update status, add resolution note)

#### **Audit logs**

* `GET /v1/audit` (org\_admin/compliance; paginated)

---

## **3\) Next.js route map and UI component plan**

### **Routes**

**Public**

* `/` landing  
* `/request-access` (creates pending org)  
* `/dispute` (public dispute intake)

**Auth**

* `/login`  
* `/callback`

**App (verified users only)**

* `/app` dashboard  
* `/app/search` search page  
* `/app/principals/[id]` principal profile with report timeline  
* `/app/reports/new` create report wizard  
* `/app/reports/[id]` report detail  
* `/app/reports/[id]/edit` amend report  
* `/app/approvals` pending approvals (compliance)  
* `/app/disputes` disputes inbox (compliance)  
* `/app/settings/org` org profile, verification status, billing  
* `/app/settings/users` user management (org\_admin)  
* `/app/audit` audit log (org\_admin/compliance)

### **Key components**

* `SearchBar` with advanced options (state, license number)  
* `PrincipalMatchList` with confidence and summary badges  
* `PrincipalTimeline` with filters (bond type, event type, date range)  
* `ReportWizard` (stepper):  
  1. principal identity  
  2. event details  
  3. amounts and references  
  4. narrative and attachments  
  5. review and submit  
* `EvidenceUploader` with file scanning status and upload confirmation  
* `ApprovalQueue` with diff view from `report_versions.snapshot_json`  
* `DisputeInbox` with threaded notes and resolution controls  
* `AuditTable` with export guardrails (role-gated)

UX rule: never show “sensitive identifiers” by default. Reveal on click with audit logging.

---

## **4\) Minimal threat model checklist (top items)**

### **Identity and access**

1. Enforce **MFA** for all accounts; block access if disabled.  
2. Require org verification before showing any results.  
3. Implement strict RBAC; deny by default.  
4. Rate limit login and search; lock out on suspicious behavior.

### **Data leakage and misuse**

5. Server-only DB access; no direct client DB queries.  
6. Signed URLs for evidence; short TTL; single-use if possible.  
7. Log every search and view; make logs tamper-evident by mirroring to append-only storage.  
8. Add “acceptable use” controls; detect bulk harvesting patterns (search bursts, alphabet sweeps).

### **Integrity and defamation risk**

9. Require attestation and approval workflow before publish.  
10. Disallow unstructured long narratives; keep it factual, short, and evidence-backed.  
11. Version all changes; never allow silent edits.  
12. Provide a dispute channel; append dispute notes without deleting history.

### **Attachment security**

13. Malware scan evidence uploads; quarantine on detection.  
14. Block dangerous file types; allow PDF, images, and limited office docs.  
15. Validate file sizes; prevent zip bombs; enforce content-type checks server-side.

### **Operational security**

16. Secrets in a proper vault; rotate signing keys and API keys.  
17. Backups; tested restores; point-in-time recovery.  
18. Least privilege for staff; production access gated and logged.  
19. Monitoring and alerting for auth anomalies, search spikes, and 5xx errors.

### **Privacy minimization**

20. Do not store SSN/DOB in MVP; if ever needed, isolate and encrypt with separate keys.

---

## **Next step I can generate immediately**

If you want to keep momentum, I can produce:

* A Prisma schema matching the tables above; plus migration plan.  
* The exact Postgres RLS policies (SQL) assuming JWT claims or session variables.  
* A “principal normalization and matching” spec (how to compute `name_normalized`, scoring, dedupe rules).

## **Redis and architecture additions**

Yes, Redis can help, but it is not required for MVP. The main benefits here are performance, abuse control, and background workflows.

### **Where Redis helps immediately**

* **Rate limiting** for search, login, dispute submissions, evidence downloads (token bucket per org, per user, per IP).  
* **Search result caching** for identical queries within a short TTL (30–120 seconds) to reduce DB load during underwriting bursts.  
* **Job queue backing** (BullMQ) for:  
  * malware scan callbacks  
  * org verification steps  
  * evidence processing (PDF metadata, checksums)  
  * audit log mirroring retries

### **Alternatives**

* If you deploy on AWS, you can do **SQS \+ Lambda** and skip Redis. If you want a simple TS stack, **Redis \+ BullMQ** is very clean.

### **Recommended MVP architecture**

* Next.js web app  
* TS API (Fastify or NestJS)  
* Postgres (Supabase or RDS)  
* Object storage (S3 or Supabase Storage)  
* Optional but recommended: **Redis** for rate limiting \+ jobs

---

## **Auth choice: Clerk vs Supabase vs Auth0/Cognito**

### **Clerk**

Good UX, fast setup, supports MFA, good session tooling. Great for MVP. If you expect enterprise SSO requirements later, Clerk can still work, but you should confirm SAML/SCIM needs with carriers early.

### **Supabase Auth**

Also workable. If you stay fully inside Supabase, it is convenient. For this product, the main risk is “security posture perception” with larger carriers, not actual capability.

### **Auth0 or Cognito**

Best for enterprise checklists. Slightly more setup. Strong choice if you plan to sell to large carriers.

### **My recommendation**

* MVP with **Clerk** (fast, polished, MFA, good developer experience).  
* Keep your API’s auth layer **OIDC/JWT standard** so you can swap to Auth0/Cognito later without rewriting everything.  
* Use Supabase mainly for Postgres and possibly Storage.

---

# **1\) Prisma schema (matching the earlier tables)**

Below is a Prisma schema that maps to the earlier Postgres design. You can paste into `prisma/schema.prisma`. Adjust enums as needed.

generator client {  
  provider \= "prisma-client-js"  
}

datasource db {  
  provider \= "postgresql"  
  url      \= env("DATABASE\_URL")  
}

enum OrgType {  
  carrier  
  agency  
}

enum OrgVerificationStatus {  
  pending  
  verified  
  rejected  
  suspended  
}

enum UserRole {  
  org\_admin  
  reporter  
  underwriter  
  compliance  
  api\_client  
}

enum PrincipalType {  
  business  
  individual  
}

enum BondType {  
  contract\_performance  
  contract\_payment  
  contract\_bid  
  commercial\_license\_permit  
  commercial\_maintenance\_warranty  
  commercial\_supply  
}

enum EventType {  
  paid\_claim  
  formal\_default\_takeover  
  cancellation\_for\_cause  
  unreimbursed\_loss  
}

enum ReportStatus {  
  draft  
  pending\_approval  
  published  
  amended  
  retracted  
}

enum DisputeStatus {  
  open  
  under\_review  
  resolved  
  rejected  
}

enum AuditAction {  
  search  
  view\_principal  
  view\_report  
  create\_report  
  update\_report  
  submit\_for\_approval  
  approve\_report  
  retract\_report  
  export  
  create\_dispute  
  update\_dispute  
  download\_evidence  
  login  
  logout  
}

model Organization {  
  id                 String               @id @default(dbgenerated("gen\_random\_uuid()")) @db.Uuid  
  orgType            OrgType              @map("org\_type")  
  legalName          String               @map("legal\_name")  
  dbaName            String?              @map("dba\_name")  
  address1           String?  
  address2           String?  
  city               String?  
  state              String?  
  zip                String?  
  verificationStatus OrgVerificationStatus @default(pending) @map("verification\_status")  
  verificationNotes  String?              @map("verification\_notes")  
  naicCode           String?              @map("naic\_code")  
  npn                String?  
  createdAt          DateTime             @default(now()) @map("created\_at")  
  updatedAt          DateTime             @default(now()) @map("updated\_at")

  users              User\[\]  
  reports            Report\[\]             @relation("ReportingOrgReports")  
  auditLogs          AuditLog\[\]

  @@map("organizations")  
  @@index(\[verificationStatus\], map: "organizations\_status\_idx")  
}

model User {  
  id           String      @id @default(dbgenerated("gen\_random\_uuid()")) @db.Uuid  
  orgId        String      @db.Uuid @map("org\_id")  
  authSubject  String      @unique @map("auth\_subject")  
  email        String  
  fullName     String?     @map("full\_name")  
  role         UserRole  
  isActive     Boolean     @default(true) @map("is\_active")  
  mfaEnforced  Boolean     @default(true) @map("mfa\_enforced")  
  createdAt    DateTime    @default(now()) @map("created\_at")  
  updatedAt    DateTime    @default(now()) @map("updated\_at")

  org          Organization @relation(fields: \[orgId\], references: \[id\])  
  submittedReports Report\[\] @relation("SubmittedBy")  
  approvedReports  Report\[\] @relation("ApprovedBy")  
  evidenceUploads  EvidenceAttachment\[\]  
  reportVersions   ReportVersion\[\]  
  auditLogs        AuditLog\[\]

  @@map("users")  
  @@index(\[orgId\], map: "users\_org\_idx")  
  @@index(\[authSubject\], map: "users\_auth\_subject\_idx")  
}

model Principal {  
  id             String     @id @default(dbgenerated("gen\_random\_uuid()")) @db.Uuid  
  principalType  PrincipalType @map("principal\_type")  
  canonicalName  String     @map("canonical\_name")  
  nameNormalized String     @map("name\_normalized")  
  state          String?  
  createdAt      DateTime   @default(now()) @map("created\_at")  
  updatedAt      DateTime   @default(now()) @map("updated\_at")

  identifiers    PrincipalIdentifier\[\]  
  aliases        PrincipalAlias\[\]  
  reports        Report\[\]  
  disputes       Dispute\[\]

  @@map("principals")  
  @@index(\[state\], map: "principals\_state\_idx")  
  // pg\_trgm index created via SQL migration, not Prisma  
}

model PrincipalIdentifier {  
  id          String   @id @default(dbgenerated("gen\_random\_uuid()")) @db.Uuid  
  principalId String   @db.Uuid @map("principal\_id")  
  idType      String   @map("id\_type")  
  idValue     String   @map("id\_value")  
  idState     String?  @map("id\_state")  
  createdAt   DateTime @default(now()) @map("created\_at")

  principal   Principal @relation(fields: \[principalId\], references: \[id\], onDelete: Cascade)

  @@map("principal\_identifiers")  
  @@index(\[idType, idValue, idState\], map: "principal\_identifiers\_lookup\_idx")  
}

model PrincipalAlias {  
  id             String   @id @default(dbgenerated("gen\_random\_uuid()")) @db.Uuid  
  principalId    String   @db.Uuid @map("principal\_id")  
  alias          String  
  aliasNormalized String  @map("alias\_normalized")  
  createdAt      DateTime @default(now()) @map("created\_at")

  principal      Principal @relation(fields: \[principalId\], references: \[id\], onDelete: Cascade)

  @@map("principal\_aliases")  
  // pg\_trgm index created via SQL migration  
}

model Report {  
  id                     String      @id @default(dbgenerated("gen\_random\_uuid()")) @db.Uuid  
  principalId             String      @db.Uuid @map("principal\_id")  
  reportingOrgId          String      @db.Uuid @map("reporting\_org\_id")  
  bondType                BondType    @map("bond\_type")  
  eventType               EventType   @map("event\_type")  
  jurisdictionState       String      @map("jurisdiction\_state")  
  eventDate               DateTime    @db.Date @map("event\_date")  
  bondAmountCents         BigInt?     @map("bond\_amount\_cents")  
  claimPaidCents          BigInt?     @map("claim\_paid\_cents")  
  outstandingBalanceCents BigInt?     @map("outstanding\_balance\_cents")  
  narrativeSummary        String?     @map("narrative\_summary")  
  bondNumber              String?     @map("bond\_number")  
  internalClaimId         String?     @map("internal\_claim\_id")  
  status                  ReportStatus @default(draft)  
  submittedById           String?     @db.Uuid @map("submitted\_by")  
  approvedById            String?     @db.Uuid @map("approved\_by")  
  publishedAt             DateTime?   @map("published\_at")  
  retractedAt             DateTime?   @map("retracted\_at")  
  createdAt               DateTime    @default(now()) @map("created\_at")  
  updatedAt               DateTime    @default(now()) @map("updated\_at")

  principal               Principal   @relation(fields: \[principalId\], references: \[id\])  
  reportingOrg            Organization @relation("ReportingOrgReports", fields: \[reportingOrgId\], references: \[id\])  
  submittedBy             User?       @relation("SubmittedBy", fields: \[submittedById\], references: \[id\])  
  approvedBy              User?       @relation("ApprovedBy", fields: \[approvedById\], references: \[id\])

  versions                ReportVersion\[\]  
  evidence                EvidenceAttachment\[\]  
  disputes                Dispute\[\]

  @@map("reports")  
  @@index(\[principalId\], map: "reports\_principal\_idx")  
  @@index(\[reportingOrgId\], map: "reports\_reporting\_org\_idx")  
  @@index(\[status\], map: "reports\_status\_idx")  
}

model ReportVersion {  
  id           String   @id @default(dbgenerated("gen\_random\_uuid()")) @db.Uuid  
  reportId     String   @db.Uuid @map("report\_id")  
  versionNum   Int      @map("version\_num")  
  changedById  String?  @db.Uuid @map("changed\_by")  
  changeSummary String? @map("change\_summary")  
  snapshotJson Json     @map("snapshot\_json")  
  createdAt    DateTime @default(now()) @map("created\_at")

  report       Report   @relation(fields: \[reportId\], references: \[id\], onDelete: Cascade)  
  changedBy    User?    @relation(fields: \[changedById\], references: \[id\])

  @@map("report\_versions")  
  @@unique(\[reportId, versionNum\], map: "report\_versions\_report\_id\_version\_num\_key")  
  @@index(\[reportId\], map: "report\_versions\_report\_idx")  
}

model EvidenceAttachment {  
  id         String   @id @default(dbgenerated("gen\_random\_uuid()")) @db.Uuid  
  reportId   String   @db.Uuid @map("report\_id")  
  storageKey String   @map("storage\_key")  
  filename   String  
  mimeType   String?  @map("mime\_type")  
  sha256     String?  
  uploadedById String? @db.Uuid @map("uploaded\_by")  
  uploadedAt DateTime @default(now()) @map("uploaded\_at")

  report     Report   @relation(fields: \[reportId\], references: \[id\], onDelete: Cascade)  
  uploadedBy User?    @relation(fields: \[uploadedById\], references: \[id\])

  @@map("evidence\_attachments")  
  @@index(\[reportId\], map: "evidence\_report\_idx")  
}

model Dispute {  
  id                 String        @id @default(dbgenerated("gen\_random\_uuid()")) @db.Uuid  
  reportId            String?       @db.Uuid @map("report\_id")  
  principalId         String?       @db.Uuid @map("principal\_id")  
  submitterName       String        @map("submitter\_name")  
  submitterEmail      String        @map("submitter\_email")  
  relationshipToPrincipal String?   @map("relationship\_to\_principal")  
  statement           String  
  status              DisputeStatus @default(open)  
  resolutionNote      String?       @map("resolution\_note")  
  createdAt           DateTime      @default(now()) @map("created\_at")  
  updatedAt           DateTime      @default(now()) @map("updated\_at")

  report              Report?       @relation(fields: \[reportId\], references: \[id\])  
  principal           Principal?    @relation(fields: \[principalId\], references: \[id\])

  @@map("disputes")  
  @@index(\[reportId\], map: "disputes\_report\_idx")  
  @@index(\[status\], map: "disputes\_status\_idx")  
}

model AuditLog {  
  id        String     @id @default(dbgenerated("gen\_random\_uuid()")) @db.Uuid  
  orgId     String?    @db.Uuid @map("org\_id")  
  userId    String?    @db.Uuid @map("user\_id")  
  action    AuditAction  
  metadata  Json?  
  ip        String?    @map("ip")  
  userAgent String?    @map("user\_agent")  
  createdAt DateTime   @default(now()) @map("created\_at")

  org       Organization? @relation(fields: \[orgId\], references: \[id\])  
  user      User?         @relation(fields: \[userId\], references: \[id\])

  @@map("audit\_logs")  
  @@index(\[orgId, createdAt\], map: "audit\_logs\_org\_time\_idx")  
  @@index(\[action, createdAt\], map: "audit\_logs\_action\_time\_idx")  
}

---

# **2\) Migration plan (Prisma \+ SQL)**

### **Step A: Prisma migrations**

1. `npx prisma migrate dev --name init`  
2. Then add a second migration for Postgres extensions and trigram indexes, because Prisma does not manage those well.

### **Step B: SQL migration file (extensions, trigram indexes, helper functions)**

Create a migration like `prisma/migrations/XXXX_add_search_indexes/migration.sql`:

create extension if not exists pgcrypto;  
create extension if not exists pg\_trgm;

create index if not exists principals\_name\_trgm\_idx  
  on principals using gin (name\_normalized gin\_trgm\_ops);

create index if not exists principal\_aliases\_trgm\_idx  
  on principal\_aliases using gin (alias\_normalized gin\_trgm\_ops);

### **Step C: RLS migration**

Create `XXXX_enable_rls/migration.sql` with the RLS policies below.

---

# **3\) RLS policies (SQL)**

This assumes you set request context variables from your API on each DB connection:

* `app.user_id` as UUID  
* `app.org_id` as UUID  
* `app.org_verified` as boolean  
* `app.user_role` as text

In Node, you set them after acquiring a connection:

select set\_config('app.user\_id',  '...', true);  
select set\_config('app.org\_id',   '...', true);  
select set\_config('app.org\_verified', 'true', true);  
select set\_config('app.user\_role', 'compliance', true);

### **Helper functions**

create or replace function app\_user\_id() returns uuid  
language sql stable as $$  
  select nullif(current\_setting('app.user\_id', true), '')::uuid;  
$$;

create or replace function app\_org\_id() returns uuid  
language sql stable as $$  
  select nullif(current\_setting('app.org\_id', true), '')::uuid;  
$$;

create or replace function app\_org\_verified() returns boolean  
language sql stable as $$  
  select coalesce(nullif(current\_setting('app.org\_verified', true), ''), 'false')::boolean;  
$$;

create or replace function app\_user\_role() returns text  
language sql stable as $$  
  select coalesce(nullif(current\_setting('app.user\_role', true), ''), '');  
$$;

### **Enable RLS**

alter table organizations enable row level security;  
alter table users enable row level security;  
alter table principals enable row level security;  
alter table principal\_identifiers enable row level security;  
alter table principal\_aliases enable row level security;  
alter table reports enable row level security;  
alter table report\_versions enable row level security;  
alter table evidence\_attachments enable row level security;  
alter table disputes enable row level security;  
alter table audit\_logs enable row level security;

### **Policies (tight and simple)**

Organizations: only your org row.

create policy org\_read\_own on organizations  
for select using (id \= app\_org\_id());

create policy org\_update\_own on organizations  
for update using (id \= app\_org\_id())  
with check (id \= app\_org\_id());

Users: read only users in same org; only org\_admin can modify.

create policy users\_read\_org on users  
for select using (org\_id \= app\_org\_id());

create policy users\_update\_org\_admin on users  
for update using (  
  org\_id \= app\_org\_id() and app\_user\_role() \= 'org\_admin'  
)  
with check (  
  org\_id \= app\_org\_id() and app\_user\_role() \= 'org\_admin'  
);

create policy users\_insert\_org\_admin on users  
for insert with check (  
  org\_id \= app\_org\_id() and app\_user\_role() \= 'org\_admin'  
);

Reports: read rules are the core.

create policy reports\_read\_reporting\_org\_all\_status on reports  
for select using (  
  app\_org\_verified()  
  and reporting\_org\_id \= app\_org\_id()  
);

create policy reports\_read\_verified\_published on reports  
for select using (  
  app\_org\_verified()  
  and status in ('published','amended')  
);

create policy reports\_write\_reporting\_org\_only on reports  
for insert with check (  
  app\_org\_verified()  
  and reporting\_org\_id \= app\_org\_id()  
  and app\_user\_role() in ('reporter','compliance','org\_admin')  
);

create policy reports\_update\_reporting\_org\_only on reports  
for update using (  
  app\_org\_verified()  
  and reporting\_org\_id \= app\_org\_id()  
  and app\_user\_role() in ('reporter','compliance','org\_admin')  
)  
with check (  
  reporting\_org\_id \= app\_org\_id()  
);

Report versions and evidence attachments inherit report visibility via joins.

create policy versions\_read\_by\_report\_access on report\_versions  
for select using (  
  exists (  
    select 1 from reports r  
    where r.id \= report\_versions.report\_id  
      and (  
        (r.reporting\_org\_id \= app\_org\_id())  
        or (app\_org\_verified() and r.status in ('published','amended'))  
      )  
  )  
);

create policy versions\_write\_reporting\_org\_only on report\_versions  
for insert with check (  
  exists (  
    select 1 from reports r  
    where r.id \= report\_versions.report\_id  
      and r.reporting\_org\_id \= app\_org\_id()  
  )  
);

create policy evidence\_read\_by\_report\_access on evidence\_attachments  
for select using (  
  exists (  
    select 1 from reports r  
    where r.id \= evidence\_attachments.report\_id  
      and (  
        (r.reporting\_org\_id \= app\_org\_id())  
        or (app\_org\_verified() and r.status in ('published','amended'))  
      )  
  )  
);

create policy evidence\_write\_reporting\_org\_only on evidence\_attachments  
for insert with check (  
  exists (  
    select 1 from reports r  
    where r.id \= evidence\_attachments.report\_id  
      and r.reporting\_org\_id \= app\_org\_id()  
  )  
);

Audit logs: org sees only its own.

create policy audit\_read\_own\_org on audit\_logs  
for select using (  
  org\_id \= app\_org\_id()  
  and app\_user\_role() in ('org\_admin','compliance')  
);

create policy audit\_insert\_any\_verified on audit\_logs  
for insert with check (app\_org\_verified());

Disputes: platform-wide handling is usually server-only; keep RLS minimal. For org view, show only disputes tied to their reports.

create policy disputes\_read\_reporting\_org on disputes  
for select using (  
  exists (  
    select 1 from reports r  
    where r.id \= disputes.report\_id  
      and r.reporting\_org\_id \= app\_org\_id()  
  )  
  and app\_user\_role() in ('org\_admin','compliance')  
);

Principals: if you use server-only DB access, you can keep principals readable; if you ever allow direct reads, you can require verified org.

create policy principals\_read\_verified on principals  
for select using (app\_org\_verified());

create policy principal\_ids\_read\_verified on principal\_identifiers  
for select using (app\_org\_verified());

create policy principal\_aliases\_read\_verified on principal\_aliases  
for select using (app\_org\_verified());

---

# **4\) Principal normalization and matching spec**

This is the part that makes the product feel “accurate” instead of noisy.

## **4.1 Normalization rules**

### **Business name normalization (`name_normalized`)**

Compute server-side at write time; store the result.

Steps:

1. Uppercase  
2. Convert `&` to `AND`  
3. Remove punctuation and extra whitespace  
4. Remove common entity suffixes at end of name:  
   * LLC, L L C, INC, INCORPORATED, CO, COMPANY, CORP, CORPORATION, LTD, LIMITED, LP, LLP, PLLC  
5. Normalize common words:  
   * “CONSTRUCTION CO” → “CONSTRUCTION”  
   * “SERVICES” may stay; do not over-normalize or you will merge unrelated entities  
6. Collapse multiple spaces to one

Example:

* “Acme Plumbing, LLC” → “ACME PLUMBING”  
* “A.C.M.E. Plumbing & Heating Inc.” → “ACME PLUMBING AND HEATING”

### **Alias normalization**

Same algorithm as above; store in `alias_normalized`.

### **Identifier normalization**

* Contractor license: uppercase, remove spaces, keep hyphens if meaningful, also store a hyphenless variant if needed.  
* EIN: store only as `ein_hash = sha256(salt + ein)`; do not store raw EIN.

## **4.2 Matching inputs**

Search request may include:

* canonical name  
* state  
* license number  
* optional address

## **4.3 Matching algorithm (MVP scoring)**

Return candidates in this order:

### **Tier 1: Deterministic match**

* Exact license number match in `principal_identifiers` (type contractor\_license, state match if provided)  
  Score: 1.00

### **Tier 2: Strong match**

* Exact `name_normalized` \+ same state  
  Score: 0.92

### **Tier 3: Fuzzy name match (pg\_trgm)**

* Use trigram similarity on `principals.name_normalized` and `principal_aliases.alias_normalized`  
* Filter to similarity ≥ 0.55 (tune)  
* If state matches, add boost

Score suggestion:

* base \= similarity(name\_normalized, query\_normalized)  
* if state matches: \+0.10 (cap at 0.95)

### **Tier 4: Multi-signal confirmation**

If you have multiple weak signals, combine:

* fuzzy name match \+ partial license match (prefix) \+ same city  
  This is Phase 2\.

## **4.4 Dedupe and “principal resolution” workflow**

When creating a report:

1. API runs search with the provided identity.  
2. If Tier 1 match exists, attach report to that principal.  
3. Else if a Tier 2 match exists and confidence \> threshold (say 0.90), attach.  
4. Else show the reporter a “possible matches” list; require explicit selection or “create new principal”.

This reduces accidental merges, which are a major legal risk.

## **4.5 Data guardrails**

* Never auto-merge principals without human action.  
* If later you add alias linking, keep it as “suggested link” pending review.

---

## **Direct answers to your questions**

### **Would the system benefit from Redis or other architecture?**

Yes; Redis is most valuable for rate limiting, caching, and job queues. Not required on day 1, but I recommend adding it early because it directly reduces abuse and improves performance.

### **Did we already cover Clerk for sign up management?**

We discussed it briefly; Clerk is a solid MVP choice. If your go-to-market includes large carriers, Auth0/Cognito may be easier for security questionnaires. You can start with Clerk and keep the API OIDC-based so swapping later is straightforward.

### **Leaning towards just Supabase?**

Supabase is fine for Postgres and Storage. For Auth, Supabase Auth can work, but I would still lean Clerk or Auth0/Cognito for MFA and enterprise posture. The hybrid approach is common and clean.

If you want, next I can provide a starter repo layout (folders, env vars, middleware, Prisma client wiring, and a couple key endpoints like `/search/principals` and `/reports`), using your preferred stack.

