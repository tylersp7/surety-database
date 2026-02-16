import { z } from "zod";
import {
  OrgType,
  BondType,
  EventType,
  UserRole,
  DisputeStatus,
  ReportStatus,
  PrincipalType,
} from "../enums/index.js";
import {
  NARRATIVE_MAX_LENGTH,
  BOND_NUMBER_MAX_LENGTH,
  INTERNAL_CLAIM_ID_MAX_LENGTH,
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  EVIDENCE_ALLOWED_MIME_TYPES,
  EVIDENCE_MAX_FILE_SIZE_BYTES,
  ASSOCIATE_RELATIONSHIPS,
} from "../constants/index.js";

// --- Pagination ---

export const PaginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
});

// --- Organization ---

export const CreateOrgSchema = z.object({
  orgType: z.nativeEnum(OrgType),
  legalName: z.string().min(1).max(500),
  dbaName: z.string().max(500).optional(),
  address1: z.string().max(500).optional(),
  address2: z.string().max(500).optional(),
  city: z.string().max(100).optional(),
  state: z.string().length(2).optional(),
  zip: z.string().max(10).optional(),
  naicCode: z.string().max(20).optional(),
  npn: z.string().max(20).optional(),
});

export const UpdateOrgSchema = CreateOrgSchema.partial().omit({ orgType: true });

// --- User ---

export const InviteUserSchema = z.object({
  email: z.string().email(),
  fullName: z.string().min(1).max(200).optional(),
  role: z.nativeEnum(UserRole),
});

export const UpdateUserSchema = z.object({
  role: z.nativeEnum(UserRole).optional(),
  isActive: z.boolean().optional(),
});

// --- Principal ---

export const PrincipalIdentifierSchema = z.object({
  idType: z.string().min(1).max(50),
  idValue: z.string().min(1).max(200),
  idState: z.string().length(2).optional(),
});

/** Associate/related individual linked to a principal */
export const PrincipalAssociateSchema = z.object({
  name: z.string().min(1).max(500),
  relationship: z.enum(ASSOCIATE_RELATIONSHIPS),
  ssnLastFour: z.string().regex(/^\d{4}$/, "Must be exactly 4 digits").optional(),
});

export const CreatePrincipalSchema = z.object({
  principalType: z.nativeEnum(PrincipalType),
  canonicalName: z.string().min(1).max(500),
  state: z.string().length(2).optional(),
  identifiers: z.array(PrincipalIdentifierSchema).optional(),
  aliases: z.array(z.string().min(1).max(500)).optional(),
  // New fields for evasion detection
  ssnLastFour: z.string().regex(/^\d{4}$/, "Must be exactly 4 digits").optional(),
  fein: z.string().regex(/^\d{2}-?\d{7}$/, "Must be 9 digits (XX-XXXXXXX)").optional(),
  dateOfBirth: z.string().date().optional(),
  spouseName: z.string().min(1).max(500).optional(),
  phoneNumber: z.string().min(7).max(20).optional(),
  associates: z.array(PrincipalAssociateSchema).max(20).optional(),
  // Address fields for cross-entity matching
  address1: z.string().max(500).optional(),
  address2: z.string().max(500).optional(),
  city: z.string().max(100).optional(),
  addressState: z.string().length(2).optional(),
  zip: z.string().max(10).optional(),
});

export const ResolvePrincipalSchema = z.object({
  canonicalName: z.string().min(1).max(500),
  state: z.string().length(2).optional(),
  licenseNumber: z.string().max(50).optional(),
  principalType: z.nativeEnum(PrincipalType).default("business"),
});

// --- Report ---

export const CreateReportSchema = z.object({
  principal: CreatePrincipalSchema,
  bondType: z.nativeEnum(BondType),
  eventType: z.nativeEnum(EventType),
  jurisdictionState: z.string().length(2),
  eventDate: z.string().date(),
  bondAmountCents: z.number().int().nonnegative().optional(),
  claimPaidCents: z.number().int().nonnegative().optional(),
  outstandingBalanceCents: z.number().int().nonnegative().optional(),
  narrativeSummary: z.string().max(NARRATIVE_MAX_LENGTH).optional(),
  bondNumber: z.string().max(BOND_NUMBER_MAX_LENGTH).optional(),
  internalClaimId: z.string().max(INTERNAL_CLAIM_ID_MAX_LENGTH).optional(),
  attestation: z.literal(true),
}).refine(
  (data) => {
    // SSN last 4 required for individual principals
    if (data.principal.principalType === "individual" && !data.principal.ssnLastFour) {
      return false;
    }
    return true;
  },
  { message: "SSN last 4 digits are required for individual principals", path: ["principal", "ssnLastFour"] }
);

export const UpdateReportSchema = z.object({
  bondType: z.nativeEnum(BondType).optional(),
  eventType: z.nativeEnum(EventType).optional(),
  jurisdictionState: z.string().length(2).optional(),
  eventDate: z.string().date().optional(),
  bondAmountCents: z.number().int().nonnegative().optional(),
  claimPaidCents: z.number().int().nonnegative().optional(),
  outstandingBalanceCents: z.number().int().nonnegative().optional(),
  narrativeSummary: z.string().max(NARRATIVE_MAX_LENGTH).optional(),
  bondNumber: z.string().max(BOND_NUMBER_MAX_LENGTH).optional(),
  internalClaimId: z.string().max(INTERNAL_CLAIM_ID_MAX_LENGTH).optional(),
  changeSummary: z.string().max(500).optional(),
});

// --- Search ---

export const SearchPrincipalsSchema = z.object({
  query: z.string().min(1).max(500),
  state: z.string().length(2).optional(),
  licenseNumber: z.string().max(50).optional(),
  // New search signals for evasion detection
  ssnLastFour: z.string().regex(/^\d{4}$/, "Must be exactly 4 digits").optional(),
  fein: z.string().max(20).optional(),
  dateOfBirth: z.string().date().optional(),
  phoneNumber: z.string().max(20).optional(),
  ...PaginationSchema.shape,
});

// --- Evidence ---

export const RequestUploadUrlSchema = z.object({
  filename: z.string().min(1).max(255),
  mimeType: z.enum(EVIDENCE_ALLOWED_MIME_TYPES as unknown as [string, ...string[]]),
  fileSize: z.number().int().positive().max(EVIDENCE_MAX_FILE_SIZE_BYTES),
});

export const ConfirmUploadSchema = z.object({
  storageKey: z.string().min(1),
  sha256: z.string().min(1),
});

// --- Dispute ---

export const CreateDisputeSchema = z.object({
  reportId: z.string().uuid().optional(),
  principalId: z.string().uuid().optional(),
  submitterName: z.string().min(1).max(200),
  submitterEmail: z.string().email(),
  relationshipToPrincipal: z.string().max(200).optional(),
  statement: z.string().min(10).max(5000),
}).refine(
  (d) => d.reportId || d.principalId,
  { message: "Either reportId or principalId is required" }
);

export const UpdateDisputeSchema = z.object({
  status: z.nativeEnum(DisputeStatus),
  resolutionNote: z.string().max(5000).optional(),
});

// --- Match Feedback ---

export const MatchFeedbackSchema = z.object({
  principalId: z.string().uuid(),
  searchQuery: z.string().min(1).max(200),
  matchTier: z.enum(["deterministic", "strong", "fuzzy"]),
  matchScore: z.number().min(0).max(1),
  confirmed: z.boolean(),
});

// --- Audit ---

export const AuditQuerySchema = z.object({
  action: z.string().optional(),
  userId: z.string().uuid().optional(),
  startDate: z.string().datetime().optional(),
  endDate: z.string().datetime().optional(),
  ...PaginationSchema.shape,
});

// --- Inferred types ---

export type CreateOrg = z.infer<typeof CreateOrgSchema>;
export type UpdateOrg = z.infer<typeof UpdateOrgSchema>;
export type InviteUser = z.infer<typeof InviteUserSchema>;
export type UpdateUser = z.infer<typeof UpdateUserSchema>;
export type CreatePrincipal = z.infer<typeof CreatePrincipalSchema>;
export type PrincipalAssociate = z.infer<typeof PrincipalAssociateSchema>;
export type ResolvePrincipal = z.infer<typeof ResolvePrincipalSchema>;
export type CreateReport = z.infer<typeof CreateReportSchema>;
export type UpdateReport = z.infer<typeof UpdateReportSchema>;
export type SearchPrincipals = z.infer<typeof SearchPrincipalsSchema>;
export type RequestUploadUrl = z.infer<typeof RequestUploadUrlSchema>;
export type ConfirmUpload = z.infer<typeof ConfirmUploadSchema>;
export type CreateDispute = z.infer<typeof CreateDisputeSchema>;
export type UpdateDispute = z.infer<typeof UpdateDisputeSchema>;
export type MatchFeedback = z.infer<typeof MatchFeedbackSchema>;
export type AuditQuery = z.infer<typeof AuditQuerySchema>;
