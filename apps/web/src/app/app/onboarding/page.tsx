"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Separator } from "@/components/ui/separator";
import { apiFetch } from "@/lib/api-client";
import { BILLING_PLANS } from "@surety/shared";
import { formatCents } from "@surety/shared";

type Step = "type" | "details" | "plan" | "waiting";

export default function OnboardingPage() {
  const router = useRouter();
  const [step, setStep] = useState<Step>("type");

  // Step 1: Org type
  const [orgType, setOrgType] = useState<"carrier" | "agency" | "">("");

  // Step 2: Org details
  const [legalName, setLegalName] = useState("");
  const [dbaName, setDbaName] = useState("");
  const [address1, setAddress1] = useState("");
  const [city, setCity] = useState("");
  const [state, setState] = useState("");
  const [zip, setZip] = useState("");
  const [naicCode, setNaicCode] = useState("");
  const [npn, setNpn] = useState("");

  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");

  const progressMap: Record<Step, number> = {
    type: 25,
    details: 50,
    plan: 75,
    waiting: 100,
  };

  async function handleCreateOrg() {
    if (!orgType || !legalName.trim()) return;
    setCreating(true);
    setError("");

    const { error: err } = await apiFetch("/orgs/signup", {
      method: "POST",
      body: JSON.stringify({
        orgType,
        legalName: legalName.trim(),
        dbaName: dbaName.trim() || undefined,
        address1: address1.trim() || undefined,
        city: city.trim() || undefined,
        state: state.trim() || undefined,
        zip: zip.trim() || undefined,
        naicCode: orgType === "carrier" ? naicCode.trim() || undefined : undefined,
        npn: orgType === "agency" ? npn.trim() || undefined : undefined,
      }),
    });

    if (err) {
      setError(err.message);
    } else {
      setStep("plan");
    }
    setCreating(false);
  }

  async function handleSelectPlan(plan: string) {
    const { data, error: err } = await apiFetch<{ checkoutUrl: string }>(
      "/billing/checkout",
      {
        method: "POST",
        body: JSON.stringify({ plan }),
      }
    );

    if (data?.checkoutUrl) {
      window.location.href = data.checkoutUrl;
    } else if (err) {
      // If not verified yet, go to waiting step
      if (err.code === "ORG_NOT_VERIFIED") {
        setStep("waiting");
      } else {
        setError(err.message);
      }
    }
  }

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">
          Welcome to Surety Registry
        </h1>
        <p className="text-muted-foreground text-sm">
          Let&apos;s set up your organization.
        </p>
      </div>

      <Progress value={progressMap[step]} className="h-2" />

      {/* Step 1: Organization Type */}
      {step === "type" && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              Step 1: Organization Type
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">
              What type of organization are you?
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <button
                className={`p-6 border rounded-lg text-left transition ${
                  orgType === "carrier"
                    ? "border-primary bg-primary/5"
                    : "hover:border-muted-foreground/40"
                }`}
                onClick={() => setOrgType("carrier")}
              >
                <h3 className="font-semibold">Surety Carrier</h3>
                <p className="text-sm text-muted-foreground mt-1">
                  We underwrite surety bonds and need to report claims and
                  search principal history.
                </p>
              </button>
              <button
                className={`p-6 border rounded-lg text-left transition ${
                  orgType === "agency"
                    ? "border-primary bg-primary/5"
                    : "hover:border-muted-foreground/40"
                }`}
                onClick={() => setOrgType("agency")}
              >
                <h3 className="font-semibold">Bond Agency</h3>
                <p className="text-sm text-muted-foreground mt-1">
                  We write bonds on behalf of carriers and need to search
                  principal history.
                </p>
              </button>
            </div>
            <div className="flex justify-end">
              <Button
                disabled={!orgType}
                onClick={() => setStep("details")}
              >
                Continue
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Step 2: Organization Details */}
      {step === "details" && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              Step 2: Organization Details
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2 md:col-span-2">
                <Label htmlFor="legalName">Legal Name *</Label>
                <Input
                  id="legalName"
                  placeholder="Acme Surety Company"
                  value={legalName}
                  onChange={(e) => setLegalName(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-2 md:col-span-2">
                <Label htmlFor="dbaName">DBA / Trade Name</Label>
                <Input
                  id="dbaName"
                  placeholder="Acme Bonds"
                  value={dbaName}
                  onChange={(e) => setDbaName(e.target.value)}
                />
              </div>
              <div className="space-y-2 md:col-span-2">
                <Label htmlFor="address1">Address</Label>
                <Input
                  id="address1"
                  placeholder="123 Main St"
                  value={address1}
                  onChange={(e) => setAddress1(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="city">City</Label>
                <Input
                  id="city"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="state">State</Label>
                  <Input
                    id="state"
                    maxLength={2}
                    placeholder="CA"
                    value={state}
                    onChange={(e) => setState(e.target.value.toUpperCase())}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="zip">ZIP</Label>
                  <Input
                    id="zip"
                    maxLength={10}
                    value={zip}
                    onChange={(e) => setZip(e.target.value)}
                  />
                </div>
              </div>
            </div>

            <Separator />

            {orgType === "carrier" ? (
              <div className="space-y-2">
                <Label htmlFor="naicCode">NAIC Code</Label>
                <Input
                  id="naicCode"
                  placeholder="12345"
                  value={naicCode}
                  onChange={(e) => setNaicCode(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  Used for verification. Find yours at naic.org.
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                <Label htmlFor="npn">National Producer Number (NPN)</Label>
                <Input
                  id="npn"
                  placeholder="1234567"
                  value={npn}
                  onChange={(e) => setNpn(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  Used for verification. Find yours at nipr.com.
                </p>
              </div>
            )}

            {error && <p className="text-sm text-destructive">{error}</p>}

            <div className="flex justify-between">
              <Button variant="outline" onClick={() => setStep("type")}>
                Back
              </Button>
              <Button
                onClick={handleCreateOrg}
                disabled={creating || !legalName.trim()}
              >
                {creating ? "Creating..." : "Create Organization"}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Step 3: Plan Selection */}
      {step === "plan" && (
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Step 3: Select a Plan
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-muted-foreground mb-4">
                All plans include a 14-day free trial. You won&apos;t be
                charged until the trial ends.
              </p>
            </CardContent>
          </Card>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {(
              Object.entries(BILLING_PLANS) as [
                string,
                (typeof BILLING_PLANS)[keyof typeof BILLING_PLANS],
              ][]
            ).map(([key, plan]) => (
              <Card
                key={key}
                className={
                  key === "professional" ? "border-primary" : ""
                }
              >
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-base">{plan.name}</CardTitle>
                    {key === "professional" && (
                      <Badge variant="default">Popular</Badge>
                    )}
                  </div>
                  <div className="mt-2">
                    <span className="text-3xl font-bold">
                      {formatCents(plan.priceMonthly)}
                    </span>
                    <span className="text-muted-foreground text-sm">
                      /month
                    </span>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  <ul className="space-y-2 text-sm">
                    {plan.features.map((feature) => (
                      <li key={feature} className="flex items-start gap-2">
                        <span className="text-primary mt-0.5">+</span>
                        <span>{feature}</span>
                      </li>
                    ))}
                  </ul>
                  <Button
                    className="w-full"
                    variant={
                      key === "professional" ? "default" : "outline"
                    }
                    onClick={() => handleSelectPlan(key)}
                  >
                    Start Free Trial
                  </Button>
                </CardContent>
              </Card>
            ))}
          </div>

          {error && (
            <p className="text-sm text-destructive text-center">{error}</p>
          )}
        </div>
      )}

      {/* Step 4: Waiting for Verification */}
      {step === "waiting" && (
        <Card>
          <CardContent className="py-12 text-center space-y-4">
            <Badge variant="secondary" className="text-sm px-4 py-1">
              Pending Verification
            </Badge>
            <h2 className="text-xl font-semibold">
              Your Organization is Being Verified
            </h2>
            <p className="text-muted-foreground max-w-md mx-auto">
              A platform administrator will review your organization details.
              This typically takes 1-2 business days. Once verified, you&apos;ll
              be able to select a plan and start using the platform.
            </p>
            <p className="text-sm text-muted-foreground">
              You&apos;ll receive an email notification when verification is
              complete.
            </p>
            <Button
              variant="outline"
              onClick={() => router.push("/app")}
            >
              Go to Dashboard
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
