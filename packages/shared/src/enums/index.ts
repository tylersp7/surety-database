export const OrgType = {
  carrier: "carrier",
  agency: "agency",
} as const;
export type OrgType = (typeof OrgType)[keyof typeof OrgType];

export const OrgVerificationStatus = {
  pending: "pending",
  verified: "verified",
  rejected: "rejected",
  suspended: "suspended",
} as const;
export type OrgVerificationStatus =
  (typeof OrgVerificationStatus)[keyof typeof OrgVerificationStatus];

export const UserRole = {
  org_admin: "org_admin",
  reporter: "reporter",
  underwriter: "underwriter",
  compliance: "compliance",
  api_client: "api_client",
} as const;
export type UserRole = (typeof UserRole)[keyof typeof UserRole];

export const PrincipalType = {
  business: "business",
  individual: "individual",
} as const;
export type PrincipalType = (typeof PrincipalType)[keyof typeof PrincipalType];

export const BondType = {
  // Contract bonds
  contract_performance: "contract_performance",
  contract_payment: "contract_payment",
  contract_bid: "contract_bid",
  contract_subdivision: "contract_subdivision",
  // Commercial bonds
  commercial_license_permit: "commercial_license_permit",
  commercial_maintenance_warranty: "commercial_maintenance_warranty",
  commercial_supply: "commercial_supply",
  commercial_public_official: "commercial_public_official",
  commercial_court_judicial: "commercial_court_judicial",
  commercial_probate_fiduciary: "commercial_probate_fiduciary",
  commercial_erisa_fidelity: "commercial_erisa_fidelity",
  commercial_environmental: "commercial_environmental",
  commercial_customs_tax: "commercial_customs_tax",
  commercial_motor_vehicle_dealer: "commercial_motor_vehicle_dealer",
} as const;
export type BondType = (typeof BondType)[keyof typeof BondType];

export const EventType = {
  paid_claim: "paid_claim",
  formal_default_takeover: "formal_default_takeover",
  cancellation_for_cause: "cancellation_for_cause",
  unreimbursed_loss: "unreimbursed_loss",
  claim_filed: "claim_filed",
  settlement: "settlement",
  voluntary_surrender: "voluntary_surrender",
  indemnity_demand: "indemnity_demand",
  material_misrepresentation: "material_misrepresentation",
  regulatory_action: "regulatory_action",
} as const;
export type EventType = (typeof EventType)[keyof typeof EventType];

export const ReportStatus = {
  draft: "draft",
  pending_approval: "pending_approval",
  published: "published",
  amended: "amended",
  retracted: "retracted",
} as const;
export type ReportStatus = (typeof ReportStatus)[keyof typeof ReportStatus];

export const DisputeStatus = {
  open: "open",
  under_review: "under_review",
  resolved: "resolved",
  rejected: "rejected",
} as const;
export type DisputeStatus =
  (typeof DisputeStatus)[keyof typeof DisputeStatus];

export const SubscriptionStatus = {
  trialing: "trialing",
  active: "active",
  past_due: "past_due",
  canceled: "canceled",
  unpaid: "unpaid",
} as const;
export type SubscriptionStatus =
  (typeof SubscriptionStatus)[keyof typeof SubscriptionStatus];

export const SubscriptionPlan = {
  starter: "starter",
  professional: "professional",
  enterprise: "enterprise",
} as const;
export type SubscriptionPlan =
  (typeof SubscriptionPlan)[keyof typeof SubscriptionPlan];

export const OnboardingStep = {
  org_created: "org_created",
  verification_requested: "verification_requested",
  plan_selected: "plan_selected",
  active: "active",
} as const;
export type OnboardingStep =
  (typeof OnboardingStep)[keyof typeof OnboardingStep];

export const AuditAction = {
  search: "search",
  view_principal: "view_principal",
  view_report: "view_report",
  create_report: "create_report",
  update_report: "update_report",
  submit_for_approval: "submit_for_approval",
  approve_report: "approve_report",
  retract_report: "retract_report",
  export: "export",
  create_dispute: "create_dispute",
  update_dispute: "update_dispute",
  download_evidence: "download_evidence",
  login: "login",
  logout: "logout",
  match_feedback: "match_feedback",
  payment_failed: "payment_failed",
  verify_org: "verify_org",
  upload_evidence: "upload_evidence",
  principal_merge: "principal_merge",
  fein_lookup: "fein_lookup",
} as const;
export type AuditAction = (typeof AuditAction)[keyof typeof AuditAction];
