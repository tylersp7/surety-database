import type { UserRole } from "../enums/index.js";

/** Standard API response wrapper */
export interface ApiResponse<T> {
  data: T;
  error?: never;
}

/** Standard API error response */
export interface ApiErrorResponse {
  data?: never;
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

/** Paginated response wrapper */
export interface PaginatedResponse<T> {
  data: T[];
  pagination: {
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
  };
}

/** Authenticated user context attached to API requests */
export interface RequestUser {
  userId: string;
  orgId: string;
  orgVerified: boolean;
  role: UserRole;
}

/** Principal search result */
export interface PrincipalSearchResult {
  principalId: string;
  canonicalName: string;
  state: string | null;
  matchConfidence: number;
  matchTier: "deterministic" | "strong" | "fuzzy";
  /** Which search signals matched (e.g. "ssn", "fein", "name_fuzzy", "spouse", "associate") */
  matchSignals?: string[];
  summary: {
    totalReports: number;
    paidClaimCount: number;
    defaultCount: number;
    mostRecentEventDate: string | null;
  };
  /** FEIN external validation status, if available */
  feinValidation?: {
    isValid: boolean | null;
    provider: string | null;
    validatedAt: string;
  } | null;
}
