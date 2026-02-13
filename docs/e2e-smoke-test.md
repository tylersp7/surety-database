# End-to-End Smoke Test Plan

**Base URL:** `https://surety-database-web.vercel.app`
**Last updated:** 2026-02-13

---

## Table of Contents

1. [Test Accounts & Data](#test-accounts--data)
2. [Scenario A: Carrier Org — Full Lifecycle](#scenario-a-carrier-org--full-lifecycle)
3. [Scenario B: Agency Org — Full Lifecycle](#scenario-b-agency-org--full-lifecycle)
4. [Scenario C: Multi-User Workflow (Role Separation)](#scenario-c-multi-user-workflow-role-separation)
5. [Scenario D: Cross-Org Search & Visibility](#scenario-d-cross-org-search--visibility)
6. [Scenario E: Dispute Filing & Resolution](#scenario-e-dispute-filing--resolution)
7. [Scenario F: Report Amendment & Retraction](#scenario-f-report-amendment--retraction)
8. [Scenario G: Team Management & Roles](#scenario-g-team-management--roles)
9. [Scenario H: Billing & Subscription](#scenario-h-billing--subscription)
10. [Scenario I: Platform Admin Operations](#scenario-i-platform-admin-operations)
11. [Scenario J: Negative / Access-Denied Tests](#scenario-j-negative--access-denied-tests)
12. [API-Only Smoke Tests](#api-only-smoke-tests)
13. [Cleanup](#cleanup)
14. [Troubleshooting](#troubleshooting)

---

## Test Accounts & Data

### Clerk Test Email Convention

Any email with `+clerk_test` in the subaddress is a test email. No actual emails are sent, and the verification code is always `424242`. See [Clerk docs](https://clerk.com/docs/guides/development/testing/test-emails-and-phones).

### Stripe Test Cards

| Card | Behavior |
|------|----------|
| `4242 4242 4242 4242` | Success |
| `4000 0000 0000 0002` | Decline |
| `4000 0025 0000 3155` | Requires 3D Secure |
| `4000 0000 0000 9995` | Insufficient funds |

All cards: any future expiry, any 3-digit CVC, any ZIP.

### Test Accounts Matrix

| Account ID | Email | Role | Org | Purpose |
|------------|-------|------|-----|---------|
| **CARRIER-ADMIN** | `carrier-admin+clerk_test@yourdomain.com` | org_admin | Carrier Org A | Primary carrier admin |
| **CARRIER-REPORTER** | `carrier-reporter+clerk_test@yourdomain.com` | reporter | Carrier Org A | Report creation only |
| **CARRIER-COMPLIANCE** | `carrier-compliance+clerk_test@yourdomain.com` | compliance | Carrier Org A | Approval & disputes |
| **CARRIER-UNDERWRITER** | `carrier-uw+clerk_test@yourdomain.com` | underwriter | Carrier Org A | Search only |
| **AGENCY-ADMIN** | `agency-admin+clerk_test@yourdomain.com` | org_admin | Agency Org B | Agency admin |
| **AGENCY-REPORTER** | `agency-reporter+clerk_test@yourdomain.com` | reporter | Agency Org B | Agency reporter |
| **PLATFORM-ADMIN** | `platform-admin+clerk_test@yourdomain.com` | org_admin | Carrier Org A | Platform admin (add Clerk ID to `PLATFORM_ADMIN_IDS`) |

Password for all test accounts: `SuretyTest2026!`
Verification code for all: `424242`

### Test Organizations

**Org A — Carrier:**

| Field | Value |
|-------|-------|
| Type | Surety Carrier |
| Legal Name | `Smoke Test Surety Company` |
| DBA | `ST Surety` |
| Address | `100 Test Boulevard, Columbus, OH 43215` |
| NAIC Code | `99999` |

**Org B — Agency:**

| Field | Value |
|-------|-------|
| Type | Bond Agency |
| Legal Name | `Smoke Test Bond Agency LLC` |
| DBA | `ST Bonds` |
| Address | `200 Agency Way, Austin, TX 73301` |
| NPN | `9999999` |

### Test Report Data

**Report 1 — Paid Claim (Carrier creates):**

| Field | Value |
|-------|-------|
| Principal Name | `Acme Construction LLC` |
| Principal Type | Business |
| State | `CA` |
| License Number | `CL-TEST-001` |
| License State | `CA` |
| Aliases | `Acme Builders, ACME Constr` |
| Bond Type | Contract Performance |
| Event Type | Paid Claim |
| Jurisdiction | `CA` |
| Event Date | `2025-06-15` |
| Bond Amount | `$250,000.00` |
| Claim Paid | `$75,000.00` |
| Outstanding Balance | `$0.00` |
| Bond Number | `PB-SMOKE-001` |
| Internal Claim ID | `CLM-SMOKE-001` |
| Narrative | `Smoke test: Principal failed to complete contracted work. Surety paid obligee's completion costs.` |

**Report 2 — Default Takeover (Carrier creates):**

| Field | Value |
|-------|-------|
| Principal Name | `Acme Construction LLC` (same principal) |
| Bond Type | Contract Payment |
| Event Type | Formal Default Takeover |
| Jurisdiction | `CA` |
| Event Date | `2025-08-22` |
| Bond Amount | `$500,000.00` |
| Claim Paid | `$120,000.00` |
| Outstanding Balance | `$380,000.00` |
| Bond Number | `PB-SMOKE-002` |
| Internal Claim ID | `CLM-SMOKE-002` |
| Narrative | `Smoke test: Formal default takeover after principal abandoned project. Completion contractor engaged.` |

**Report 3 — Cancellation for Cause (Agency creates):**

| Field | Value |
|-------|-------|
| Principal Name | `Riverside Plumbing Inc` |
| Principal Type | Business |
| State | `TX` |
| License Number | `TX-PLB-5678` |
| License State | `TX` |
| Bond Type | Commercial License Permit |
| Event Type | Cancellation for Cause |
| Jurisdiction | `TX` |
| Event Date | `2025-09-10` |
| Bond Amount | `$100,000.00` |
| Claim Paid | `$0.00` |
| Outstanding Balance | `$0.00` |
| Bond Number | `LP-SMOKE-003` |
| Narrative | `Smoke test: Bond cancelled for cause after licensee failed to maintain required insurance.` |

**Report 4 — Individual Principal (Agency creates):**

| Field | Value |
|-------|-------|
| Principal Name | `John Doe` |
| Principal Type | Individual |
| State | `TX` |
| Bond Type | Commercial License Permit |
| Event Type | Unreimbursed Loss |
| Jurisdiction | `TX` |
| Event Date | `2025-07-01` |
| Bond Amount | `$50,000.00` |
| Claim Paid | `$25,000.00` |
| Outstanding Balance | `$25,000.00` |
| Bond Number | `LP-SMOKE-004` |
| Narrative | `Smoke test: Individual contractor failed to reimburse surety for paid claim.` |

### Test Dispute Data

| Field | Value |
|-------|-------|
| Submitter Name | `Jane Principal` |
| Submitter Email | `jane.principal@example.com` |
| Relationship | `I am the named principal` |
| Statement | `Smoke test dispute: I believe this report contains inaccurate information about the claim amount. The actual claim paid was significantly lower than reported. I have supporting documentation available.` |

---

## Scenario A: Carrier Org — Full Lifecycle

**Goal:** Onboard a surety carrier, create reports, and publish them.

**User:** CARRIER-ADMIN

### A1. Sign Up & Create Organization

1. Navigate to `{BASE_URL}/sign-up`
2. Enter email: `carrier-admin+clerk_test@yourdomain.com`, password: `SuretyTest2026!`
3. Enter verification code: `424242`
4. **Expected:** Redirected to `/app/onboarding`
5. Select **Surety Carrier**
6. Fill in Org A details (legal name, address, NAIC `99999`)
7. Click "Create Organization"
8. **Expected:** Advances to Plan Selection step

### A2. Admin Verification

> Org must be verified by platform admin before proceeding. See [Scenario I](#scenario-i-platform-admin-operations).

1. Platform admin approves "Smoke Test Surety Company" at `/app/admin/verifications`
2. Return to CARRIER-ADMIN session
3. Refresh `/app/onboarding`

### A3. Select Plan & Stripe Checkout

1. Click "Start Free Trial" on **Starter** plan ($149/mo)
2. **Expected:** Redirected to Stripe Checkout
3. Enter test card `4242 4242 4242 4242`, expiry `12/30`, CVC `123`
4. Complete checkout
5. **Expected:** Redirected to `/app` with dashboard loaded
6. **Verify:** Settings > Billing shows "Trial" badge, plan "Starter", trial end date ~14 days out

### A4. Create Report 1 (Paid Claim)

1. Navigate to `/app/reports/new`
2. Fill in Report 1 data (Acme Construction LLC, Contract Performance, Paid Claim)
3. Complete all 5 steps, check attestation
4. Click "Create Draft Report"
5. **Expected:** Redirected to report detail page with "Draft" status badge
6. **Record:** Report 1 ID = `_____________`

### A5. Submit Report 1

1. On report detail page, click "Submit for Approval"
2. **Expected:** Status changes to "Pending Approval"
3. **Expected:** "Approve" and "Reject" buttons appear

### A6. Approve Report 1

1. Click "Approve"
2. **Expected:** Status changes to "Published"
3. **Expected:** Published date appears in workflow sidebar
4. **Expected:** Dashboard shows: Total Reports: 1, Published: 1

### A7. Create & Publish Report 2 (Same Principal)

1. Repeat steps A4-A6 with Report 2 data (Acme Construction LLC, Contract Payment, Default Takeover)
2. **Expected:** Same principal resolved (not duplicated)
3. **Expected:** Dashboard shows: Total Reports: 2, Published: 2
4. **Record:** Report 2 ID = `_____________`

### A8. Search for Principal

1. Navigate to `/app/search`
2. Search: `Acme Construction`, State: `CA`
3. **Expected:** Results show `Acme Construction LLC` with:
   - Report count: `2 report(s)`
   - Match confidence badge
4. Click the result
5. **Expected:** Principal detail page shows 2 published reports

### A9. Dashboard Verification

1. Navigate to `/app`
2. **Expected:** Stat cards show Total: 2, Published: 2, Pending: 0
3. **Expected:** Recent Reports table lists both reports

### A10. Audit Log

1. Navigate to `/app/audit`
2. **Expected:** Entries for: `create_report` (x2), `submit_for_approval` (x2), `approve_report` (x2), `search`, `view_principal`

**Scenario A Result:** [ ] PASS / [ ] FAIL

---

## Scenario B: Agency Org — Full Lifecycle

**Goal:** Onboard a bond agency separately and create their own reports.

**User:** AGENCY-ADMIN

### B1. Sign Up & Create Organization

1. Sign up with `agency-admin+clerk_test@yourdomain.com`
2. Verification code: `424242`
3. Select **Bond Agency**
4. Fill in Org B details (legal name, address, NPN `9999999`)
5. **Expected:** Advances to Plan Selection

### B2. Admin Verification + Checkout

1. Platform admin approves "Smoke Test Bond Agency LLC"
2. Return to AGENCY-ADMIN session
3. Select **Professional** plan ($399/mo)
4. Complete Stripe checkout with test card
5. **Expected:** Dashboard loads

### B3. Create Report 3 (Cancellation for Cause)

1. Create Report 3 (Riverside Plumbing Inc, Commercial License Permit, Cancellation for Cause)
2. Submit for approval
3. Approve report
4. **Expected:** Published with "Cancellation For Cause" event type
5. **Record:** Report 3 ID = `_____________`

### B4. Create Report 4 (Individual Principal)

1. Create Report 4 (John Doe, Individual, Unreimbursed Loss)
2. Submit and approve
3. **Expected:** Principal type shows "Individual" (not Business)
4. **Record:** Report 4 ID = `_____________`

### B5. Verify Agency Dashboard

1. Navigate to `/app`
2. **Expected:** Stat cards show Total: 2, Published: 2
3. **Expected:** Reports are for Org B principals only (not Org A's Acme reports)

### B6. Search Across Orgs

1. Navigate to `/app/search`
2. Search: `Acme Construction`
3. **Expected:** Org A's published Acme reports are visible to Org B
4. Click the result
5. **Expected:** Principal detail shows Org A's 2 published reports

### B7. Settings — Agency-Specific

1. Navigate to `/app/settings`
2. **Expected:** Organization tab shows:
   - Type: "Agency"
   - NPN Number (not NAIC Code)
   - Verification status: "verified"

**Scenario B Result:** [ ] PASS / [ ] FAIL

---

## Scenario C: Multi-User Workflow (Role Separation)

**Goal:** Test the proper separation of duties across different user roles within a single org.

**Prerequisite:** Org A (Carrier) fully set up from Scenario A.

### C1. Invite Team Members

**User:** CARRIER-ADMIN

1. Navigate to `/app/settings` > Team Members tab
2. Click "Invite User"
3. Invite `carrier-reporter+clerk_test@yourdomain.com` as **Reporter**
4. Invite `carrier-compliance+clerk_test@yourdomain.com` as **Compliance**
5. Invite `carrier-uw+clerk_test@yourdomain.com` as **Underwriter**
6. **Expected:** Each invite appears in team list

### C2. Reporter Creates Draft

**User:** CARRIER-REPORTER (sign up with invited email, verification code `424242`)

1. Navigate to `/app/reports/new`
2. Create a report:
   - Principal: `Beta Builders Corp`, Type: Business, State: `NY`
   - Bond Type: Contract Bid, Event: Paid Claim
   - Jurisdiction: `NY`, Date: `2025-11-01`
   - Bond Amount: `$175,000.00`, Claim Paid: `$50,000.00`
   - Narrative: `Multi-user test: Reporter-created report for approval workflow.`
3. Click "Create Draft Report"
4. **Expected:** Draft created
5. Click "Submit for Approval"
6. **Expected:** Status changes to "Pending Approval"
7. **Record:** Report C ID = `_____________`

### C3. Reporter Cannot Approve

**User:** CARRIER-REPORTER

1. Navigate to report detail page
2. **Expected:** "Approve" button is NOT visible (reporter role cannot approve)
3. Navigate to `/app/approvals`
4. **Expected:** Page loads but reporter cannot take approve/reject actions on their own report

### C4. Compliance Officer Approves

**User:** CARRIER-COMPLIANCE (sign up with invited email, verification code `424242`)

1. Navigate to `/app/approvals`
2. **Expected:** Report C appears in pending list
3. Click "Approve"
4. **Expected:** Report moves to published status

### C5. Compliance Manages Disputes

**User:** CARRIER-COMPLIANCE

1. Navigate to `/app/disputes`
2. **Expected:** Page loads (compliance has access)
3. **Expected:** Disputes inbox visible

### C6. Underwriter Searches Only

**User:** CARRIER-UNDERWRITER (sign up with invited email, verification code `424242`)

1. Navigate to `/app/search`
2. Search: `Beta Builders`
3. **Expected:** Published report visible in results
4. Navigate to `/app/reports/new`
5. **Expected:** Access denied or form cannot submit (underwriter cannot create reports)

### C7. Underwriter Cannot Access Admin Pages

**User:** CARRIER-UNDERWRITER

1. Navigate to `/app/approvals`
2. **Expected:** Page loads but shows empty or restricted (underwriter cannot approve)
3. Navigate to `/app/disputes`
4. **Expected:** Page loads but may show empty or restricted access
5. Navigate to `/app/audit`
6. **Expected:** Access denied (underwriter cannot view audit logs)

### C8. Admin Changes Roles

**User:** CARRIER-ADMIN

1. Navigate to `/app/settings` > Team Members
2. Change CARRIER-REPORTER role from "Reporter" to "Compliance"
3. **Expected:** Role updates in table
4. Sign in as CARRIER-REPORTER
5. Navigate to `/app/approvals`
6. **Expected:** Now has approval capabilities (role was changed)

**Scenario C Result:** [ ] PASS / [ ] FAIL

---

## Scenario D: Cross-Org Search & Visibility

**Goal:** Verify that published reports are visible to other verified orgs, but drafts and retracted reports are not.

**Prerequisites:** Scenarios A and B completed (both orgs have published reports).

### D1. Org B Searches for Org A's Principal

**User:** AGENCY-ADMIN

1. Navigate to `/app/search`
2. Search: `Acme Construction`, State: `CA`
3. **Expected:** Results show Acme Construction LLC
4. **Expected:** Report count reflects Org A's 2 published reports
5. Click the result to view principal detail
6. **Expected:** Shows 2 published reports from Org A

### D2. Org A Searches for Org B's Principal

**User:** CARRIER-ADMIN

1. Search: `Riverside Plumbing`
2. **Expected:** Results show Riverside Plumbing Inc (Org B's published report)
3. Search: `John Doe`
4. **Expected:** Results show John Doe (Individual principal from Org B)

### D3. Fuzzy Name Matching

**User:** Either org admin

1. Search: `Acme Builders` (alias, not exact canonical name)
2. **Expected:** Results include `Acme Construction LLC` (alias-based match)
3. Note match confidence — should be lower than exact name match

### D4. License Number Search

**User:** Either org admin

1. Search with License Number: `CL-TEST-001`, State: `CA`
2. **Expected:** Results include `Acme Construction LLC` (deterministic match via license number)
3. **Expected:** Match tier shows "deterministic" or highest confidence

### D5. Search Feedback

**User:** AGENCY-ADMIN

1. Search: `Acme Construction`
2. Click thumbs-up on the result
3. **Expected:** Toast "Match confirmed"
4. **Expected:** Feedback buttons disabled for that result

### D6. Unpublished Reports Not Visible

**User:** CARRIER-ADMIN

1. Create a new draft report (do NOT submit):
   - Principal: `Ghost Corp`, Business, `FL`
   - Bond Type: Contract Performance, Event: Paid Claim
2. **User:** AGENCY-ADMIN
3. Search: `Ghost Corp`
4. **Expected:** No results (draft report not visible to other orgs)

**Scenario D Result:** [ ] PASS / [ ] FAIL

---

## Scenario E: Dispute Filing & Resolution

**Goal:** Test the full dispute lifecycle from public filing through internal resolution.

**Prerequisites:** Scenario A completed (published reports exist with known IDs).

### E1. File Dispute (Public — No Auth)

1. Using `curl` or an HTTP client (no authentication):

```bash
BASE="https://surety-database-web.vercel.app/api/v1"

curl -s -X POST "$BASE/disputes" \
  -H "Content-Type: application/json" \
  -d '{
    "reportId": "<REPORT_1_ID>",
    "submitterName": "Jane Principal",
    "submitterEmail": "jane.principal@example.com",
    "relationshipToPrincipal": "I am the named principal",
    "statement": "Smoke test dispute: I believe this report contains inaccurate information about the claim amount. The actual claim paid was significantly lower than reported. I have supporting documentation available."
  }' | jq .
```

2. **Expected:** 201 response with `{ disputeId, status: "open" }`
3. **Record:** Dispute ID = `_____________`

### E2. View Dispute in Inbox

**User:** CARRIER-ADMIN or CARRIER-COMPLIANCE

1. Navigate to `/app/disputes`
2. **Expected:** Stat cards show: Total: 1, Open/Under Review: 1, Resolved: 0
3. **Expected:** Dispute appears in table:
   - Disputant: `Jane Principal`
   - Principal: `Acme Construction LLC`
   - Status: "Open"

### E3. Review & Update Dispute

**User:** CARRIER-COMPLIANCE

1. Click "Review" on the dispute
2. **Expected:** Dialog opens with dispute details
3. Change status to **Under Review**
4. Click "Update Dispute"
5. **Expected:** Status badge updates to "Under Review"

### E4. Resolve Dispute

1. Click "Review" again
2. Change status to **Resolved**
3. Add resolution note: `Claim amount verified against original documentation. Report is accurate. Dispute resolved.`
4. Click "Update Dispute"
5. **Expected:** Status changes to "Resolved"
6. **Expected:** Stat cards: Resolved: 1, Open/Under Review: 0

### E5. Dispute Rate Limiting

1. File 5 more disputes via curl (same IP)
2. **Expected:** 6th request returns `429 Too Many Requests` with `X-RateLimit-*` headers

**Scenario E Result:** [ ] PASS / [ ] FAIL

---

## Scenario F: Report Amendment & Retraction

**Goal:** Test post-publication report modifications.

**Prerequisite:** Scenario A completed (Report 1 is published).

### F1. Amend a Published Report

**User:** CARRIER-ADMIN

1. Navigate to Report 1 detail page
2. (If an edit button exists) Edit the report, or use API:

```bash
curl -s -X PATCH "$BASE/reports/<REPORT_1_ID>" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <CLERK_TOKEN>" \
  -d '{
    "outstandingBalanceCents": 1500000,
    "changeSummary": "Updated outstanding balance to reflect partial recovery"
  }' | jq .
```

3. **Expected:** Status changes from "Published" to "Amended"
4. **Expected:** New version created in version history
5. Navigate to report detail page
6. **Expected:** Version History shows v2 with change summary

### F2. Verify Amended Report Still Searchable

**User:** AGENCY-ADMIN

1. Search: `Acme Construction`
2. **Expected:** Acme Construction still appears in results (amended = still visible)

### F3. Retract a Report

**User:** CARRIER-ADMIN or CARRIER-COMPLIANCE

1. Navigate to Report 2 detail page
2. Click "Retract Report"
3. Confirm in alert dialog
4. **Expected:** Status changes to "Retracted"
5. **Expected:** Retracted date appears in workflow sidebar

### F4. Verify Retracted Report Not Searchable

**User:** AGENCY-ADMIN

1. Search: `Acme Construction`
2. **Expected:** Report count for Acme drops by 1 (retracted report no longer counted)
3. Click to view principal detail
4. **Expected:** Only the amended report (Report 1) is listed; retracted Report 2 is hidden

### F5. Retracted Report Still Visible to Own Org

**User:** CARRIER-ADMIN

1. Navigate to `/app`
2. **Expected:** Dashboard still shows Report 2 (own org sees all statuses)
3. Navigate to Report 2 detail page
4. **Expected:** Report loads with "Retracted" status badge

**Scenario F Result:** [ ] PASS / [ ] FAIL

---

## Scenario G: Team Management & Roles

**Goal:** Test user invitation, role changes, and access boundaries.

**Prerequisite:** Org A set up from Scenario A.

### G1. Invite Users

**User:** CARRIER-ADMIN

1. Navigate to `/app/settings` > Team Members
2. **Expected:** Team list shows at least the admin user
3. Click "Invite User"
4. Invite `test-reporter+clerk_test@yourdomain.com` as **Reporter**
5. **Expected:** User appears in team list

### G2. Change User Role

1. In the team table, change the invited user's role from "Reporter" to "Compliance"
2. **Expected:** Dropdown updates, change takes effect immediately
3. Change back to "Reporter"
4. **Expected:** Role reverts

### G3. View Billing Status (Any Role)

**User:** CARRIER-REPORTER (or any non-admin user)

1. Navigate to `/app/settings` > Billing tab
2. **Expected:** Shows current plan (Starter), trial status, "Manage Billing" button
3. Click "Manage Billing"
4. **Expected:** Redirected to Stripe billing portal

### G4. Non-Admin Cannot Edit Org Profile

**User:** CARRIER-REPORTER

1. Navigate to `/app/settings` > Organization tab
2. **Expected:** Org profile is visible but save should be restricted
3. Try to save changes via API:

```bash
curl -s -X PATCH "$BASE/orgs/me" \
  -H "Authorization: Bearer <REPORTER_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"orgName": "Hacked Name"}' | jq .
```

4. **Expected:** 403 Forbidden (reporter cannot update org profile)

### G5. Non-Admin Cannot Invite Users

**User:** CARRIER-REPORTER

1. Try inviting via API:

```bash
curl -s -X POST "$BASE/orgs/me/users" \
  -H "Authorization: Bearer <REPORTER_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"email": "hacker@evil.com", "role": "org_admin"}' | jq .
```

2. **Expected:** 403 Forbidden

**Scenario G Result:** [ ] PASS / [ ] FAIL

---

## Scenario H: Billing & Subscription

**Goal:** Test billing flows including checkout, portal, and plan display.

### H1. Stripe Checkout Flow

> Already tested in Scenarios A and B during onboarding.

**Verification:**
1. Navigate to `/app/settings` > Billing
2. **Expected:** Shows plan name, price, and trial end date
3. **Expected:** Badge shows "Trial" (within 14-day trial period)

### H2. Stripe Billing Portal

**User:** CARRIER-ADMIN

1. Navigate to `/app/settings` > Billing
2. Click "Manage Billing"
3. **Expected:** Redirected to Stripe customer portal
4. **Expected:** Can see subscription details, payment method, invoices
5. Navigate back to the app

### H3. Declined Card at Checkout

1. Sign up a fresh test user: `decline-test+clerk_test@yourdomain.com`
2. Create org, get verified
3. Select a plan
4. At Stripe Checkout, use decline card: `4000 0000 0000 0002`
5. **Expected:** Card is declined, user stays on checkout page
6. **Expected:** No subscription created

### H4. Duplicate Checkout Prevention

**User:** CARRIER-ADMIN (already subscribed)

1. Via API:

```bash
curl -s -X POST "$BASE/billing/checkout" \
  -H "Authorization: Bearer <ADMIN_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"plan": "professional"}' | jq .
```

2. **Expected:** 409 Conflict ("Already subscribed")

**Scenario H Result:** [ ] PASS / [ ] FAIL

---

## Scenario I: Platform Admin Operations

**Goal:** Test all platform admin capabilities.

**Setup:** Add CARRIER-ADMIN's Clerk user ID to `PLATFORM_ADMIN_IDS` env var in Vercel.

**User:** PLATFORM-ADMIN (or CARRIER-ADMIN if their Clerk ID is in PLATFORM_ADMIN_IDS)

### I1. Admin Dashboard

1. Navigate to `/app/admin`
2. **Expected:** Admin link visible in sidebar (shield icon)
3. **Expected:** Dashboard shows system-wide metrics:
   - Total organizations count
   - Pending verifications count
   - Total reports count
   - Active subscriptions count
   - Total searches performed
   - Open disputes count

### I2. Org Verification — Approve

1. Navigate to `/app/admin/verifications`
2. **Expected:** Pending orgs table (used during Scenarios A and B)
3. Click "Approve" on a pending org
4. Confirm in dialog
5. **Expected:** Org removed from pending list
6. **Expected:** Toast confirmation message

### I3. Org Verification — Reject

1. Create a new test org (sign up a fresh user, create org)
2. Navigate to `/app/admin/verifications`
3. Click "Reject" on the new org
4. **Expected:** Org removed from pending list with "rejected" status
5. Sign in as the rejected user
6. **Expected:** Cannot proceed past onboarding (org not verified)

### I4. Duplicate Principal Detection

1. Navigate to `/app/admin/duplicates`
2. **Expected:** Page loads with potential duplicate principals
3. If duplicates exist (e.g., similar names across reports):
   - Review similarity scores
   - Click merge on a pair
   - **Expected:** Principals merged (reports reassigned to kept principal)

### I5. Search Analytics

1. Navigate to `/app/admin/analytics`
2. **Expected:** Shows match feedback data:
   - Confirmation rates by tier (deterministic, strong, fuzzy)
   - Top rejected queries (if any negative feedback was given)
   - Daily feedback volume

### I6. Non-Admin Cannot Access Admin Routes

**User:** CARRIER-REPORTER (not a platform admin)

1. Navigate to `/app/admin`
2. **Expected:** Admin link NOT visible in sidebar
3. Direct URL access to `/app/admin`:
4. **Expected:** No admin data loaded (API returns `isAdmin: false`)

**Scenario I Result:** [ ] PASS / [ ] FAIL

---

## Scenario J: Negative / Access-Denied Tests

**Goal:** Verify that unauthorized actions are properly blocked.

### J1. Unauthenticated API Access

```bash
BASE="https://surety-database-web.vercel.app/api/v1"

# Reports list (should 401)
curl -s -o /dev/null -w "%{http_code}" "$BASE/reports"
# Expected: 401

# Search (should 401)
curl -s -o /dev/null -w "%{http_code}" -X POST "$BASE/search/principals" \
  -H "Content-Type: application/json" \
  -d '{"query":"test"}'
# Expected: 401

# Admin metrics (should 401)
curl -s -o /dev/null -w "%{http_code}" "$BASE/admin/metrics"
# Expected: 401
```

### J2. Unverified Org Cannot Search

1. Sign up fresh user: `unverified+clerk_test@yourdomain.com`
2. Create org (do NOT get admin verification)
3. Skip checkout (or complete it — either way org is not verified)
4. Try to search via API or UI
5. **Expected:** 403 with `ORG_NOT_VERIFIED` error

### J3. No Subscription Cannot Create Reports

1. Sign up fresh user with a verified org but do NOT complete Stripe checkout
2. Try to create a report
3. **Expected:** 402 or 403 with subscription-related error

### J4. Reporter Cannot Approve Reports

**User:** CARRIER-REPORTER

```bash
curl -s -o /dev/null -w "%{http_code}" -X POST \
  "$BASE/reports/<REPORT_ID>/approve" \
  -H "Authorization: Bearer <REPORTER_TOKEN>"
# Expected: 403 (reporter not in allowed roles for approve)
```

### J5. Underwriter Cannot Create Reports

**User:** CARRIER-UNDERWRITER

```bash
curl -s -o /dev/null -w "%{http_code}" -X POST "$BASE/reports" \
  -H "Authorization: Bearer <UW_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"principal":{"canonicalName":"Test","principalType":"business"},"bondType":"contract_performance","eventType":"paid_claim","jurisdictionState":"NY","eventDate":"2025-01-01"}'
# Expected: 403 (underwriter not in allowed roles)
```

### J6. Cross-Org Report Modification Blocked

**User:** AGENCY-ADMIN

```bash
# Try to update Org A's report from Org B
curl -s -o /dev/null -w "%{http_code}" -X PATCH \
  "$BASE/reports/<ORG_A_REPORT_ID>" \
  -H "Authorization: Bearer <AGENCY_ADMIN_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"narrativeSummary": "Hacked"}'
# Expected: 404 (report not found for this org)
```

### J7. Cross-Org Draft Not Visible

**User:** AGENCY-ADMIN

```bash
# Try to view Org A's draft report from Org B
curl -s -o /dev/null -w "%{http_code}" \
  "$BASE/reports/<ORG_A_DRAFT_REPORT_ID>" \
  -H "Authorization: Bearer <AGENCY_ADMIN_TOKEN>"
# Expected: 404 (draft not visible to other orgs)
```

### J8. Non-Admin Platform Admin Routes

**User:** CARRIER-REPORTER (not in PLATFORM_ADMIN_IDS)

```bash
curl -s -o /dev/null -w "%{http_code}" "$BASE/admin/metrics" \
  -H "Authorization: Bearer <REPORTER_TOKEN>"
# Expected: 403

curl -s -o /dev/null -w "%{http_code}" "$BASE/admin/orgs/pending" \
  -H "Authorization: Bearer <REPORTER_TOKEN>"
# Expected: 403
```

### J9. Health Check (Always Public)

```bash
curl -s "$BASE/health" | jq .
# Expected: 200 with {"status":"ok","database":"connected","timestamp":"..."}
```

**Scenario J Result:** [ ] PASS / [ ] FAIL

---

## API-Only Smoke Tests

Quick curl tests for core API endpoints:

```bash
BASE="https://surety-database-web.vercel.app/api/v1"

# 1. Health (public)
echo "=== Health ==="
curl -s "$BASE/health" | jq .

# 2. Unauthenticated → 401
echo "=== Auth Required ==="
curl -s -o /dev/null -w "reports: %{http_code}\n" "$BASE/reports"
curl -s -o /dev/null -w "search:  %{http_code}\n" -X POST "$BASE/search/principals" \
  -H "Content-Type: application/json" -d '{"query":"test"}'
curl -s -o /dev/null -w "admin:   %{http_code}\n" "$BASE/admin/metrics"

# 3. Dispute filing (public, rate-limited)
echo "=== Dispute (public) ==="
curl -s -X POST "$BASE/disputes" \
  -H "Content-Type: application/json" \
  -d '{
    "principalId": "<SOME_PRINCIPAL_ID>",
    "submitterName": "API Test",
    "submitterEmail": "apitest@example.com",
    "statement": "API smoke test dispute filing - this is a test with enough characters to pass validation."
  }' | jq .
```

---

## Cleanup

After smoke testing:

### Clerk Dashboard (dev instance)
- Delete all test users (`*+clerk_test@*`)

### Stripe Dashboard (test mode)
- Cancel test subscriptions
- Delete test customers (optional)

### Database (Supabase SQL Editor)
```sql
-- Find test orgs
SELECT id, legal_name, org_type, verification_status
FROM organizations
WHERE legal_name IN ('Smoke Test Surety Company', 'Smoke Test Bond Agency LLC');

-- Cascading deletes will clean up related records:
-- reports, report_versions, evidence, disputes, audit_log, users, webhook_outbox
DELETE FROM organizations WHERE legal_name = 'Smoke Test Surety Company';
DELETE FROM organizations WHERE legal_name = 'Smoke Test Bond Agency LLC';

-- Clean up test principals (if no longer referenced)
DELETE FROM principals WHERE canonical_name IN ('Acme Construction LLC', 'Riverside Plumbing Inc', 'John Doe', 'Beta Builders Corp', 'Ghost Corp');
```

### Vercel Environment
- Remove test Clerk user IDs from `PLATFORM_ADMIN_IDS` (if added just for testing)

---

## Troubleshooting

| Symptom | Cause | Fix |
|---------|-------|-----|
| `/app` redirects to `/app/onboarding` | User has no org in DB | Complete org signup flow |
| "ORG_NOT_VERIFIED" on plan selection | Org not approved by admin | Approve via admin panel |
| Stripe checkout doesn't redirect back | Missing `NEXT_PUBLIC_APP_URL` | Set to production URL in Vercel env |
| 500 on any API route | Server error | Check Vercel runtime logs |
| "No matching plan" error | Invalid plan key | Must be `starter`, `professional`, or `enterprise` |
| Report actions return 403 | Wrong role or expired subscription | Check role and subscription status |
| Admin panel not visible | User not in `PLATFORM_ADMIN_IDS` | Add Clerk user ID to env var |
| Search returns empty | No published reports | Complete create → submit → approve first |
| `TypeError: Do not know how to serialize a BigInt` | BigInt fields in JSON | Fixed — use `bigIntSafeJson()` |
| `Cannot read properties of undefined (reading 'replace')` | API response shape mismatch | Fixed — report detail flattening |
| Rate limit 429 on disputes | IP hit 5/hour limit | Wait 1 hour or test from different IP |
| Clerk verification code not working | Not using `+clerk_test` format | Email must contain `+clerk_test` |

---

## Role Capabilities Quick Reference

| Capability | org_admin | compliance | reporter | underwriter |
|------------|:---------:|:----------:|:--------:|:-----------:|
| Create reports | Yes | Yes | Yes | No |
| Submit for approval | Yes | Yes | Yes | No |
| Approve / retract | Yes | Yes | No | No |
| Search principals | Yes | Yes | Yes | Yes |
| View audit log | Yes | Yes | No | No |
| Manage disputes | Yes | Yes | No | No |
| Manage team | Yes | No | No | No |
| Edit org profile | Yes | No | No | No |
| View billing | Yes | Yes | Yes | Yes |
| Upload evidence | Yes | Yes | Yes | No |

---

## Test Execution Summary

| Scenario | Description | Result |
|----------|-------------|--------|
| A | Carrier Org — Full Lifecycle | [ ] |
| B | Agency Org — Full Lifecycle | [ ] |
| C | Multi-User Workflow (Role Separation) | [ ] |
| D | Cross-Org Search & Visibility | [ ] |
| E | Dispute Filing & Resolution | [ ] |
| F | Report Amendment & Retraction | [ ] |
| G | Team Management & Roles | [ ] |
| H | Billing & Subscription | [ ] |
| I | Platform Admin Operations | [ ] |
| J | Negative / Access-Denied Tests | [ ] |
