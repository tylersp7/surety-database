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
  summary: {
    totalReports: number;
    paidClaimCount: number;
    defaultCount: number;
    mostRecentEventDate: string | null;
  };
}
