import { auth } from "@clerk/nextjs/server";
import { prisma } from "./db";
import type { RequestUser } from "@surety/shared";

/**
 * Resolve the current Clerk session into a local RequestUser.
 *
 * - Verifies Clerk JWT via `auth()`
 * - Looks up local user by `auth_subject`
 * - Returns null if unauthenticated or user not found
 */
export async function resolveUser(): Promise<RequestUser | null> {
  const { userId: clerkUserId } = await auth();
  if (!clerkUserId) return null;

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
