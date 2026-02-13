# End-to-End Smoke Test Flow

**Base URL:** `https://surety-database-web.vercel.app`
**Last updated:** 2026-02-13

---

## Test Credentials

### Stripe Sandbox Test Card

| Field | Value |
|-------|-------|
| Card Number | `4242 4242 4242 4242` |
| Expiration | Any future date (e.g. `12/30`) |
| CVC | Any 3 digits (e.g. `123`) |
| ZIP | Any 5 digits (e.g. `10001`) |

Other useful Stripe test cards:
- **Decline:** `4000 0000 0000 0002`
- **Requires authentication:** `4000 0025 0000 3155`
- **Insufficient funds:** `4000 0000 0000 9995`

### Test User (Clerk)

Create a new account during the test with:

| Field | Value |
|-------|-------|
| Email | `smoketest+carrier@yourdomain.com` (or any valid email) |
| Password | `SuretyTest2026!` (minimum 8 chars) |

> Clerk is in test mode — you can sign up with any email without verification.

### Test Organization Data

**Carrier org:**

| Field | Value |
|-------|-------|
| Organization Type | Surety Carrier |
| Legal Name | `Smoke Test Surety Company` |
| DBA Name | `ST Surety` |
| Address | `100 Test Boulevard` |
| City | `Columbus` |
| State | `OH` |
| ZIP | `43215` |
| NAIC Code | `99999` |

**Agency org (alternative):**

| Field | Value |
|-------|-------|
| Organization Type | Bond Agency |
| Legal Name | `Smoke Test Bond Agency LLC` |
| DBA Name | `ST Bonds` |
| Address | `200 Agency Way` |
| City | `Austin` |
| State | `TX` |
| ZIP | `73301` |
| NPN | `9999999` |

### Test Report Data

| Field | Value |
|-------|-------|
| Principal Name | `Acme Construction LLC` |
| Principal Type | Business |
| State of Operation | `CA` |
| License Number | `CL-TEST-001` |
| License State | `CA` |
| Aliases | `Acme Builders, ACME Constr` |
| Bond Type | Contract Performance |
| Event Type | Paid Claim |
| Jurisdiction State | `CA` |
| Event Date | `2025-06-15` |
| Bond Amount | `250000.00` |
| Claim Paid | `75000.00` |
| Outstanding Balance | `0.00` |
| Bond Number | `PB-SMOKE-001` |
| Internal Claim ID | `CLM-SMOKE-001` |
| Narrative | `Smoke test: Principal failed to complete contracted work. Surety paid obligee's completion costs.` |
| Attestation | Checked (true) |

### Test Search Data

| Field | Value |
|-------|-------|
| Search Query | `Acme Construction` |
| State Filter | `CA` |
| License Number | `CL-TEST-001` |

---

## Test Flow

### Phase 1: Authentication & Onboarding

#### Step 1: Sign Up

1. Navigate to `{BASE_URL}/sign-up`
2. Enter test email and password
3. Complete Clerk signup form
4. **Expected:** Redirected to `/app/onboarding`

#### Step 2: Create Organization

1. **Step 1 of onboarding** — Select "Surety Carrier" (or "Bond Agency")
2. Click "Continue"
3. **Step 2 of onboarding** — Fill in organization details:
   - Legal Name: `Smoke Test Surety Company`
   - DBA Name: `ST Surety`
   - Address: `100 Test Boulevard`
   - City: `Columbus`
   - State: `OH`
   - ZIP: `43215`
   - NAIC Code: `99999` (for carrier) / NPN: `9999999` (for agency)
4. Click "Create Organization"
5. **Expected:** Advances to Step 3 (Plan Selection)

#### Step 3: Select Plan + Stripe Checkout

1. Three plan cards should display:
   - Starter ($149/mo)
   - Professional ($399/mo) — highlighted "Popular"
   - Enterprise ($999/mo)
2. Click "Start Free Trial" on **Starter** plan
3. **Possible outcomes:**
   - **If org is already verified:** Redirected to Stripe Checkout
   - **If org is pending verification:** Shows "Pending Verification" step (move to Step 3a)

#### Step 3a: Admin Verification (if needed)

> The org must be verified by a platform admin before billing can proceed.
> This requires `PLATFORM_ADMIN_IDS` to include a Clerk user ID.

1. Sign in as platform admin
2. Navigate to `/app/admin/verifications`
3. Find "Smoke Test Surety Company" in the pending list
4. Click "Approve"
5. Confirm in dialog
6. **Expected:** Org removed from pending list, toast "Smoke Test Surety Company has been approved."
7. Sign back in as the test user
8. Return to `/app/onboarding`, select a plan again
9. **Expected:** Redirected to Stripe Checkout

#### Step 4: Complete Stripe Checkout

1. On Stripe Checkout page, enter:
   - Card: `4242 4242 4242 4242`
   - Exp: `12/30`
   - CVC: `123`
   - ZIP: `10001`
   - Name/Email: anything
2. Click "Subscribe" / "Start trial"
3. **Expected:** Redirected back to the app (likely `/app`)
4. **Expected:** Stripe webhook fires `checkout.session.completed`, setting:
   - `subscriptionStatus: trialing`
   - `subscriptionPlan: starter`
   - `onboardingStep: active`

#### Step 5: Verify Dashboard Access

1. Navigate to `/app`
2. **Expected:** Dashboard page loads with:
   - "Dashboard" heading
   - Quick search bar
   - Stat cards (all zeros for new org)
   - "No reports yet" message with "Create Your First Report" button

---

### Phase 2: Core Workflows

#### Step 6: Create a Report

1. Navigate to `/app/reports/new` (or click "Create Your First Report")
2. **Step 1 — Principal:**
   - Principal Name: `Acme Construction LLC`
   - Type: `Business`
   - State: `CA`
   - License Number: `CL-TEST-001`
   - License State: `CA`
   - Aliases: `Acme Builders, ACME Constr`
3. Click "Continue"
4. **Step 2 — Event Details:**
   - Bond Type: `Contract Performance`
   - Event Type: `Paid Claim`
   - Jurisdiction State: `CA`
   - Event Date: `2025-06-15`
5. Click "Continue"
6. **Step 3 — Amounts:**
   - Bond Amount: `250000.00`
   - Claim Paid: `75000.00`
   - Outstanding Balance: `0.00`
   - Bond Number: `PB-SMOKE-001`
   - Internal Claim ID: `CLM-SMOKE-001`
7. Click "Continue"
8. **Step 4 — Narrative:**
   - Narrative: `Smoke test: Principal failed to complete contracted work. Surety paid obligee's completion costs.`
   - Check the **Attestation** checkbox
9. Click "Continue"
10. **Step 5 — Review:** Verify all information is correct
11. Click "Create Draft Report"
12. **Expected:** Toast "Report created as draft", redirected to report detail page
13. **Expected:** Report shows status badge "Draft"

#### Step 7: Submit Report for Approval

1. On the report detail page (from Step 6 redirect)
2. Click "Submit for Approval"
3. **Expected:** Status badge changes to "Pending Approval"
4. **Expected:** "Approve" and "Reject" buttons now visible

#### Step 8: Approve Report

1. Still on the report detail page
2. Click "Approve"
3. **Expected:** Status badge changes to "Published"
4. **Expected:** Published date appears in the workflow sidebar

> Note: In a real multi-user setup, a different user with `org_admin` or `compliance` role
> would approve. For smoke testing, the same user can approve their own report if they have
> the right role.

---

### Phase 3: Search & Discovery

#### Step 9: Search for a Principal

1. Navigate to `/app/search`
2. Enter `Acme Construction` in the Principal Name field
3. Optionally set State to `CA`
4. Click "Search"
5. **Expected:** Results show `Acme Construction LLC` with:
   - State badge: `CA`
   - Report count: `1 report(s)`
   - Paid claim count: `1 paid claim(s)`
   - Match confidence badge (High/Medium/Low with percentage)
   - Match tier badge (e.g., "fuzzy" or "strong")

#### Step 10: View Principal Detail

1. Click on the `Acme Construction LLC` result card
2. **Expected:** Navigated to `/app/principals/{id}`
3. **Expected:** Shows principal details and associated reports

#### Step 11: Search Feedback

1. Go back to `/app/search` and re-run the same search
2. Click the thumbs-up icon on the Acme Construction result
3. **Expected:** Toast "Match confirmed"
4. **Expected:** Thumbs up/down buttons become disabled for that result

---

### Phase 4: Dashboard Verification

#### Step 12: Dashboard Quick Search

1. Navigate to `/app`
2. Enter `Acme Construction` in the dashboard search bar
3. Click "Search"
4. **Expected:** Redirected to `/app/search?q=Acme%20Construction`
5. **Expected:** Search results appear

#### Step 13: Dashboard Stats

1. Navigate to `/app`
2. **Expected:** Stat cards show:
   - Total Reports: 1
   - Pending Approvals: 0
   - Published: 1
3. **Expected:** Recent Reports table shows the smoke test report with:
   - Principal: `Acme Construction LLC (CA)`
   - Bond Type: `Contract Performance`
   - Event: `Paid Claim`
   - Status: `published` badge

---

### Phase 5: Additional Features

#### Step 14: Audit Log

1. Navigate to `/app/audit`
2. **Expected:** Shows audit trail entries for:
   - `create_report` — report creation
   - `submit_for_approval` — report submission
   - `approve_report` — report approval
   - `search` — principal search(es)
   - `match_feedback` — search feedback

#### Step 15: Retract a Report (optional)

1. Navigate to `/app/reports/{reportId}` (the smoke test report)
2. Click "Retract Report"
3. Confirm in the alert dialog
4. **Expected:** Status badge changes to "Retracted"
5. **Expected:** Retracted date appears in workflow sidebar

---

### Phase 6: Admin Panel (requires PLATFORM_ADMIN_IDS)

> Set `PLATFORM_ADMIN_IDS` in Vercel env to include your Clerk user ID.

#### Step 16: Admin Dashboard

1. Navigate to `/app/admin`
2. **Expected:** Admin dashboard loads with platform-wide metrics

#### Step 17: Admin Org Verifications

1. Navigate to `/app/admin/verifications`
2. **Expected:** Table of pending org verification requests

#### Step 18: Admin Search Analytics

1. Navigate to `/app/admin/analytics`
2. **Expected:** Search analytics data (if searches have been performed)

#### Step 19: Admin Duplicate Detection

1. Navigate to `/app/admin/duplicates`
2. **Expected:** Potential duplicate principals list

---

## API-Only Smoke Tests

These can be run via `curl` or any HTTP client against the production API:

```bash
BASE="https://surety-database-web.vercel.app/api/v1"

# 1. Health check (no auth required)
curl -s "$BASE/health" | jq .
# Expected: {"status":"ok","database":"connected","timestamp":"..."}

# 2. Unauthenticated access (should 401)
curl -s -o /dev/null -w "%{http_code}" "$BASE/reports"
# Expected: 401

# 3. Search without auth (should 401)
curl -s -o /dev/null -w "%{http_code}" -X POST "$BASE/search/principals" \
  -H "Content-Type: application/json" \
  -d '{"query":"test"}'
# Expected: 401
```

---

## Cleanup

After smoke testing, consider:

1. **Delete test user** in Clerk Dashboard (dev instance)
2. **Cancel test subscription** in Stripe Dashboard (test mode)
3. **Delete test org/reports** from database if desired:
   ```sql
   -- Find the test org
   SELECT id, legal_name FROM organizations WHERE legal_name = 'Smoke Test Surety Company';
   -- Cascading deletes will clean up related records
   ```

---

## Troubleshooting

| Symptom | Cause | Fix |
|---------|-------|-----|
| `/app` redirects to `/app/onboarding` | User has no org in DB | Complete org signup flow |
| "ORG_NOT_VERIFIED" on plan selection | Org not approved by admin | Approve via admin panel |
| Stripe checkout doesn't redirect back | Missing `NEXT_PUBLIC_APP_URL` in Vercel | Set to `https://surety-database-web.vercel.app` |
| 500 on any API route | Check Vercel runtime logs | `vercel logs` or Vercel dashboard |
| "No matching plan" error | Plan key mismatch | Must be `starter`, `professional`, or `enterprise` |
| Report actions return 403 | Wrong user role or subscription expired | Check subscription status in DB |
| Admin panel not visible in sidebar | User not in `PLATFORM_ADMIN_IDS` | Add Clerk user ID to env var |
| Search returns empty | No published reports yet | Complete the full create → submit → approve flow first |
