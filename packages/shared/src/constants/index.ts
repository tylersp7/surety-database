// Principal matching thresholds
export const MATCH_THRESHOLD_DETERMINISTIC = 1.0;
export const MATCH_THRESHOLD_FEIN = 0.95;
export const MATCH_THRESHOLD_STRONG = 0.92;
export const MATCH_THRESHOLD_FUZZY_MIN = 0.55;
export const MATCH_STATE_BOOST = 0.1;
export const MATCH_CROSS_SIGNAL_BOOST = 0.05;
export const MATCH_SCORE_CAP = 0.99;

// Report constraints
export const NARRATIVE_MAX_LENGTH = 2000;
export const BOND_NUMBER_MAX_LENGTH = 50;
export const INTERNAL_CLAIM_ID_MAX_LENGTH = 100;

// Evidence constraints
export const EVIDENCE_MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024; // 25MB
export const EVIDENCE_MAX_FILES_PER_REPORT = 10;
export const EVIDENCE_ALLOWED_MIME_TYPES = [
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/tiff",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
] as const;

// Display
export const REPORT_DISPLAY_WINDOW_YEARS = 7;

// Pagination
export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

// Billing
export const BILLING_PLANS = {
  starter: {
    name: "Starter",
    priceMonthly: 14900, // $149/mo in cents
    features: [
      "Up to 50 reports/month",
      "Up to 100 searches/month",
      "3 user seats",
      "Email support",
    ],
  },
  professional: {
    name: "Professional",
    priceMonthly: 39900, // $399/mo in cents
    features: [
      "Up to 500 reports/month",
      "Unlimited searches",
      "10 user seats",
      "Priority support",
      "API access",
    ],
  },
  enterprise: {
    name: "Enterprise",
    priceMonthly: 99900, // $999/mo in cents
    features: [
      "Unlimited reports",
      "Unlimited searches",
      "Unlimited user seats",
      "Dedicated support",
      "API access",
      "Custom integrations",
      "SLA guarantee",
    ],
  },
} as const;

export const TRIAL_DURATION_DAYS = 14;

// Entity suffixes to strip during name normalization
export const ENTITY_SUFFIXES = [
  "LLC",
  "L L C",
  "INC",
  "INCORPORATED",
  "CO",
  "COMPANY",
  "CORP",
  "CORPORATION",
  "LTD",
  "LIMITED",
  "LP",
  "LLP",
  "PLLC",
  "PC",
  "PA",
  "DBA",
] as const;

// Generational suffixes to strip from individual names
export const GENERATIONAL_SUFFIXES = [
  "JR",
  "SR",
  "II",
  "III",
  "IV",
  "V",
  "JUNIOR",
  "SENIOR",
] as const;

// Associate relationship types
export const ASSOCIATE_RELATIONSHIPS = [
  "owner",
  "spouse",
  "partner",
  "officer",
  "registered_agent",
  "guarantor",
  "director",
] as const;
