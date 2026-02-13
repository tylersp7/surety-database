import { auth } from "@clerk/nextjs/server";
import { prisma } from "./db";
import type { RequestUser, UserRole } from "@surety/shared";

/**
 * Resolve the current Clerk session into a local RequestUser.
 *
 * Optimization: tries to read orgId/role from Clerk publicMetadata first
 * (embedded in the JWT, no DB query needed). Falls back to DB lookup if
 * metadata is missing or incomplete.
 */
export async function resolveUser(): Promise<RequestUser | null> {
  const session = await auth();
  const clerkUserId = session.userId;
  if (!clerkUserId) return null;

  // Try fast path: read from Clerk session claims (publicMetadata)
  const metadata = session.sessionClaims?.publicMetadata as
    | { userId?: string; orgId?: string; role?: string; orgVerified?: boolean }
    | undefined;

  if (metadata?.userId && metadata?.orgId && metadata?.role) {
    return {
      userId: metadata.userId,
      orgId: metadata.orgId,
      orgVerified: metadata.orgVerified ?? false,
      role: metadata.role as UserRole,
    };
  }

  // Slow path: DB lookup (for users without metadata yet)
  const user = await prisma.user.findUnique({
    where: { authSubject: clerkUserId },
    include: { org: { select: { id: true, verificationStatus: true } } },
  });

  if (!user || !user.isActive) return null;

  return {
    userId: user.id,
    orgId: user.org.id,
    orgVerified: user.org.verificationStatus === "verified",
    role: user.role,
  };
}
