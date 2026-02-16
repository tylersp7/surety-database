"use client";

import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { apiFetch } from "@/lib/api-client";
import { BILLING_PLANS } from "@surety/shared";
import { formatCents } from "@surety/shared";

interface OrgProfile {
  id: string;
  legalName: string;
  dbaName: string | null;
  orgType: string;
  verificationStatus: string;
  npn: string | null;
  naicCode: string | null;
}

const verificationColors: Record<string, "default" | "secondary" | "outline" | "destructive"> = {
  pending: "secondary",
  verified: "default",
  rejected: "destructive",
  suspended: "destructive",
};

export default function SettingsPage() {
  const [org, setOrg] = useState<OrgProfile | null>(null);
  const [loadingOrg, setLoadingOrg] = useState(true);
  const [saving, setSaving] = useState(false);

  // Org form state
  const [orgName, setOrgName] = useState("");

  // Billing
  const [billingStatus, setBillingStatus] = useState<{
    subscriptionStatus: string | null;
    subscriptionPlan: string | null;
    trialEndsAt: string | null;
    hasStripeCustomer: boolean;
  } | null>(null);
  const [loadingBilling, setLoadingBilling] = useState(true);
  const [openingPortal, setOpeningPortal] = useState(false);

  useEffect(() => {
    apiFetch<OrgProfile>("/orgs/me").then(({ data }) => {
      if (data) {
        setOrg(data);
        setOrgName(data.legalName);
      }
      setLoadingOrg(false);
    });

    apiFetch<{
      subscriptionStatus: string | null;
      subscriptionPlan: string | null;
      trialEndsAt: string | null;
      hasStripeCustomer: boolean;
    }>("/billing/status").then(({ data }) => {
      if (data) setBillingStatus(data);
      setLoadingBilling(false);
    });
  }, []);

  async function handleSaveOrg(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const { data } = await apiFetch<OrgProfile>("/orgs/me", {
      method: "PATCH",
      body: JSON.stringify({
        legalName: orgName.trim(),
      }),
    });
    if (data) setOrg(data);
    setSaving(false);
  }

  async function handleOpenBillingPortal() {
    setOpeningPortal(true);
    const { data } = await apiFetch<{ portalUrl: string }>("/billing/portal", {
      method: "POST",
    });
    if (data?.portalUrl) {
      window.location.href = data.portalUrl;
    }
    setOpeningPortal(false);
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Settings</h1>
        <p className="text-muted-foreground text-sm">
          Manage your organization profile and billing.
        </p>
      </div>

      <Tabs defaultValue="organization">
        <TabsList>
          <TabsTrigger value="organization">Organization</TabsTrigger>
          <TabsTrigger value="billing">Billing</TabsTrigger>
        </TabsList>

        {/* Organization Tab */}
        <TabsContent value="organization" className="space-y-4 mt-4">
          {loadingOrg ? (
            <p className="text-sm text-muted-foreground">Loading...</p>
          ) : org ? (
            <>
              <Card>
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-base">
                      Organization Profile
                    </CardTitle>
                    <Badge
                      variant={
                        verificationColors[org.verificationStatus] ?? "outline"
                      }
                    >
                      {org.verificationStatus}
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent>
                  <form onSubmit={handleSaveOrg} className="space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <Label htmlFor="orgName">Legal Name</Label>
                        <Input
                          id="orgName"
                          value={orgName}
                          onChange={(e) => setOrgName(e.target.value)}
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="orgType">Type</Label>
                        <Input
                          id="orgType"
                          value={
                            org.orgType === "carrier"
                              ? "Surety Carrier"
                              : "Agency"
                          }
                          disabled
                        />
                      </div>
                      {org.dbaName && (
                        <div className="space-y-2">
                          <Label>DBA Name</Label>
                          <Input value={org.dbaName} disabled />
                        </div>
                      )}
                      <div className="space-y-2">
                        <Label>
                          {org.orgType === "carrier"
                            ? "NAIC Code"
                            : "NPN Number"}
                        </Label>
                        <Input
                          value={
                            (org.orgType === "carrier"
                              ? org.naicCode
                              : org.npn) ?? "Not provided"
                          }
                          disabled
                        />
                      </div>
                    </div>
                    <div className="flex justify-end">
                      <Button type="submit" disabled={saving}>
                        {saving ? "Saving..." : "Save Changes"}
                      </Button>
                    </div>
                  </form>
                </CardContent>
              </Card>

              {org.verificationStatus === "pending" && (
                <Card className="border-amber-200 bg-amber-50 dark:border-amber-900 dark:bg-amber-950">
                  <CardContent className="pt-6">
                    <p className="text-sm">
                      Your organization is pending verification. A platform
                      administrator will review your submission. You&apos;ll be
                      able to access all features once verified.
                    </p>
                  </CardContent>
                </Card>
              )}
            </>
          ) : (
            <p className="text-sm text-muted-foreground">
              Unable to load organization profile.
            </p>
          )}
        </TabsContent>

        {/* Billing Tab */}
        <TabsContent value="billing" className="space-y-4 mt-4">
          {loadingBilling ? (
            <p className="text-sm text-muted-foreground">Loading...</p>
          ) : billingStatus ? (
            <>
              <Card>
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-base">
                      Subscription
                    </CardTitle>
                    {billingStatus.subscriptionStatus && (
                      <Badge
                        variant={
                          billingStatus.subscriptionStatus === "active" ||
                          billingStatus.subscriptionStatus === "trialing"
                            ? "default"
                            : billingStatus.subscriptionStatus === "past_due"
                              ? "secondary"
                              : "destructive"
                        }
                      >
                        {billingStatus.subscriptionStatus === "trialing"
                          ? "Trial"
                          : billingStatus.subscriptionStatus
                              ?.replace(/_/g, " ")
                              .replace(/\b\w/g, (c) => c.toUpperCase())}
                      </Badge>
                    )}
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  {billingStatus.subscriptionPlan ? (
                    <div className="space-y-2">
                      <div className="text-sm">
                        <span className="font-medium">Current Plan:</span>{" "}
                        <span>
                          {BILLING_PLANS[
                            billingStatus.subscriptionPlan as keyof typeof BILLING_PLANS
                          ]?.name ?? billingStatus.subscriptionPlan}
                        </span>
                        <span className="text-muted-foreground ml-2">
                          (
                          {formatCents(
                            BILLING_PLANS[
                              billingStatus.subscriptionPlan as keyof typeof BILLING_PLANS
                            ]?.priceMonthly ?? 0
                          )}
                          /mo)
                        </span>
                      </div>
                      {billingStatus.trialEndsAt && (
                        <p className="text-sm text-muted-foreground">
                          Trial ends:{" "}
                          {new Date(
                            billingStatus.trialEndsAt
                          ).toLocaleDateString()}
                        </p>
                      )}
                      <Button
                        onClick={handleOpenBillingPortal}
                        disabled={openingPortal}
                      >
                        {openingPortal
                          ? "Opening..."
                          : "Manage Billing"}
                      </Button>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <p className="text-sm text-muted-foreground">
                        No active subscription.
                      </p>
                      <Button
                        onClick={() =>
                          (window.location.href = "/app/onboarding?step=plan")
                        }
                      >
                        Choose a Plan
                      </Button>
                    </div>
                  )}
                </CardContent>
              </Card>

              {billingStatus.subscriptionStatus === "past_due" && (
                <Card className="border-amber-200 bg-amber-50 dark:border-amber-900 dark:bg-amber-950">
                  <CardContent className="pt-6">
                    <p className="text-sm">
                      Your payment is past due. Please update your payment
                      method to avoid service interruption.
                    </p>
                    <Button
                      variant="outline"
                      className="mt-2"
                      onClick={handleOpenBillingPortal}
                    >
                      Update Payment Method
                    </Button>
                  </CardContent>
                </Card>
              )}
            </>
          ) : (
            <p className="text-sm text-muted-foreground">
              Unable to load billing information.
            </p>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
