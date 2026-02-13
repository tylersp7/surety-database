import { withAuth, apiSuccess, isPlatformAdmin } from "@/lib/api";

/**
 * GET /api/v1/admin/status — Check if current user is a platform admin.
 */
export const GET = withAuth(async (_req, { user }) => {
  return apiSuccess({ isAdmin: isPlatformAdmin(user) });
});
