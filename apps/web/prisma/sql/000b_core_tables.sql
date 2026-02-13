-- Part 2/5: Core Tables (organizations, users, principals, identifiers, aliases)
-- Run in Supabase SQL Editor AFTER Part 1

CREATE TABLE "organizations" (
  "id"                    UUID         NOT NULL DEFAULT gen_random_uuid(),
  "org_type"              "OrgType"    NOT NULL,
  "legal_name"            TEXT         NOT NULL,
  "dba_name"              TEXT,
  "address1"              TEXT,
  "address2"              TEXT,
  "city"                  TEXT,
  "state"                 TEXT,
  "zip"                   TEXT,
  "verification_status"   "OrgVerificationStatus" NOT NULL DEFAULT 'pending',
  "verification_notes"    TEXT,
  "naic_code"             TEXT,
  "npn"                   TEXT,
  "stripe_customer_id"    TEXT         UNIQUE,
  "stripe_subscription_id" TEXT        UNIQUE,
  "subscription_status"   "SubscriptionStatus",
  "subscription_plan"     "SubscriptionPlan",
  "trial_ends_at"         TIMESTAMPTZ,
  "onboarding_step"       "OnboardingStep" NOT NULL DEFAULT 'org_created',
  "created_at"            TIMESTAMPTZ  NOT NULL DEFAULT now(),
  "updated_at"            TIMESTAMPTZ  NOT NULL DEFAULT now(),

  CONSTRAINT "organizations_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "organizations_status_idx" ON "organizations" ("verification_status");

CREATE TABLE "users" (
  "id"           UUID       NOT NULL DEFAULT gen_random_uuid(),
  "org_id"       UUID       NOT NULL,
  "auth_subject" TEXT       NOT NULL UNIQUE,
  "email"        TEXT       NOT NULL,
  "full_name"    TEXT,
  "role"         "UserRole" NOT NULL,
  "is_active"    BOOLEAN    NOT NULL DEFAULT true,
  "mfa_enforced" BOOLEAN    NOT NULL DEFAULT true,
  "created_at"   TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updated_at"   TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT "users_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "users_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE RESTRICT
);

CREATE INDEX "users_org_idx" ON "users" ("org_id");

CREATE TABLE "principals" (
  "id"              UUID            NOT NULL DEFAULT gen_random_uuid(),
  "principal_type"  "PrincipalType" NOT NULL,
  "canonical_name"  TEXT            NOT NULL,
  "name_normalized" TEXT            NOT NULL,
  "state"           TEXT,
  "created_at"      TIMESTAMPTZ     NOT NULL DEFAULT now(),
  "updated_at"      TIMESTAMPTZ     NOT NULL DEFAULT now(),

  CONSTRAINT "principals_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "principals_state_idx" ON "principals" ("state");

CREATE TABLE "principal_identifiers" (
  "id"           UUID        NOT NULL DEFAULT gen_random_uuid(),
  "principal_id" UUID        NOT NULL,
  "id_type"      TEXT        NOT NULL,
  "id_value"     TEXT        NOT NULL,
  "id_state"     TEXT,
  "created_at"   TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT "principal_identifiers_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "principal_identifiers_principal_id_fkey" FOREIGN KEY ("principal_id") REFERENCES "principals"("id") ON DELETE CASCADE
);

CREATE INDEX "principal_identifiers_lookup_idx" ON "principal_identifiers" ("id_type", "id_value", "id_state");

CREATE TABLE "principal_aliases" (
  "id"               UUID        NOT NULL DEFAULT gen_random_uuid(),
  "principal_id"     UUID        NOT NULL,
  "alias"            TEXT        NOT NULL,
  "alias_normalized" TEXT        NOT NULL,
  "created_at"       TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT "principal_aliases_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "principal_aliases_principal_id_fkey" FOREIGN KEY ("principal_id") REFERENCES "principals"("id") ON DELETE CASCADE
);
