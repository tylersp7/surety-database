import { NextRequest } from "next/server";
import { auth, clerkClient, currentUser } from "@clerk/nextjs/server";
import { prisma } from "@/lib/db";
import { apiSuccess, apiError, parseBody } from "@/lib/api";
import { CreateOrgSchema } from "@surety/shared";

/**
 * POST /api/v1/orgs/signup — Requires Clerk session.
 * Creates a new organization + the founding User record atomically.
 * This is the critical step that bridges Clerk auth → local DB user.
 */
export async function POST(req: NextRequest) {
  try {
    const { userId: clerkUserId } = await auth();
    if (!clerkUserId) {
      return apiError("UNAUTHORIZED", "Must be signed in to create an organization", 401);
    }

    // Check if this Clerk user already has a local User record
    const existingUser = await prisma.user.findUnique({
      where: { authSubject: clerkUserId },
    });
    if (existingUser) {
      return apiError("CONFLICT", "You already belong to an organization", 409);
    }

    const data = await parseBody(req, CreateOrgSchema);

    // Get email from Clerk session
    const clerkUser = await currentUser();
    const email = clerkUser?.emailAddresses?.[0]?.emailAddress ?? "";
    const fullName = [clerkUser?.firstName, clerkUser?.lastName]
      .filter(Boolean)
      .join(" ") || null;

    // Create Org + User atomically
    const result = await prisma.$transaction(async (tx) => {
      const org = await tx.organization.create({
        data: {
          orgType: data.orgType,
          legalName: data.legalName,
          dbaName: data.dbaName,
          address1: data.address1,
          address2: data.address2,
          city: data.city,
          state: data.state,
          zip: data.zip,
          naicCode: data.naicCode,
          npn: data.npn,
          verificationStatus: "pending",
        },
      });

      const user = await tx.user.create({
        data: {
          authSubject: clerkUserId,
          orgId: org.id,
          email,
          fullName,
          role: "org_admin",
          isActive: true,
        },
      });

      return { org, user };
    });

    // Embed org/role in Clerk metadata to skip DB query on future requests
    const clerk = await clerkClient();
    clerk.users.updateUserMetadata(clerkUserId, {
      publicMetadata: {
        userId: result.user.id,
        orgId: result.org.id,
        role: result.user.role,
        orgVerified: false,
      },
    }).catch((err) => {
      console.error("[orgs/signup] Failed to set Clerk metadata:", err);
    });

    return apiSuccess(
      {
        orgId: result.org.id,
        userId: result.user.id,
        verificationStatus: result.org.verificationStatus,
      },
      201
    );
  } catch (err) {
    if (err instanceof Error && err.name === "ZodError") {
      return apiError("VALIDATION_ERROR", "Invalid request body", 400, err);
    }
    console.error("[orgs/signup]", err);
    return apiError("INTERNAL_ERROR", "Failed to create organization", 500);
  }
}
