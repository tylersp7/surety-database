import { NextRequest } from "next/server";
import { clerkClient } from "@clerk/nextjs/server";
import { prisma } from "@/lib/db";
import {
  withAuth,
  withPlatformAdmin,
  apiSuccess,
  apiError,
  parseBody,
} from "@/lib/api";
import { CreateOrgSchema } from "@surety/shared";
import { z } from "zod";
import { createLogger } from "@/lib/logger";

const SignupBodySchema = CreateOrgSchema.extend({
  foundingAdminEmail: z.string().email().optional(),
});

/**
 * POST /api/v1/orgs/signup — Platform admin only.
 * Creates a new organization and optionally invites a founding org_admin
 * via Clerk invitation email.
 */
export const POST = withAuth(
  withPlatformAdmin(async (req, { user }) => {
    try {
      const data = await parseBody(req, SignupBodySchema);

      // Create the organization
      const org = await prisma.organization.create({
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

      let foundingUserId: string | null = null;

      // If a founding admin email was provided, create a pending user + send Clerk invitation
      if (data.foundingAdminEmail) {
        const newUser = await prisma.user.create({
          data: {
            orgId: org.id,
            authSubject: `pending_${crypto.randomUUID()}`,
            email: data.foundingAdminEmail,
            role: "org_admin",
            isActive: false,
          },
        });
        foundingUserId = newUser.id;

        const clerk = await clerkClient();
        try {
          await clerk.invitations.createInvitation({
            emailAddress: data.foundingAdminEmail,
            redirectUrl: `${process.env.NEXT_PUBLIC_APP_URL}/app`,
            publicMetadata: {
              userId: newUser.id,
              orgId: org.id,
              role: "org_admin",
              orgVerified: false,
            },
            ignoreExisting: true,
          });
        } catch (inviteErr) {
          // Clean up the pending user if invitation fails
          await prisma.user.delete({ where: { id: newUser.id } });
          createLogger("orgs/signup", req).error("Clerk invitation failed", inviteErr instanceof Error ? inviteErr : undefined);
          return apiError(
            "INVITATION_FAILED",
            "Organization created but failed to send invitation. Please try inviting the admin separately.",
            500
          );
        }
      }

      return apiSuccess(
        {
          orgId: org.id,
          verificationStatus: org.verificationStatus,
          foundingAdminInvited: !!data.foundingAdminEmail,
          foundingUserId,
        },
        201
      );
    } catch (err) {
      if (err instanceof Error && err.name === "ZodError") {
        return apiError("VALIDATION_ERROR", "Invalid request body", 400, err);
      }
      createLogger("orgs/signup", req).error("Failed to create organization", err instanceof Error ? err : undefined);
      return apiError("INTERNAL_ERROR", "Failed to create organization", 500);
    }
  })
);
