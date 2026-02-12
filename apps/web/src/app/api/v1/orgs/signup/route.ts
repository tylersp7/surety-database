import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { apiSuccess, apiError, parseBody } from "@/lib/api";
import { CreateOrgSchema } from "@surety/shared";

/**
 * POST /api/v1/orgs/signup — Public endpoint.
 * Creates a new organization in "pending" verification state.
 */
export async function POST(req: NextRequest) {
  try {
    const data = await parseBody(req, CreateOrgSchema);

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

    return apiSuccess(
      {
        orgId: org.id,
        verificationStatus: org.verificationStatus,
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
