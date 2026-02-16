"use client";

import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { apiFetch } from "@/lib/api-client";
import { toast } from "sonner";

const US_STATES = [
  "AL","AK","AZ","AR","CA","CO","CT","DE","FL","GA","HI","ID","IL","IN","IA",
  "KS","KY","LA","ME","MD","MA","MI","MN","MS","MO","MT","NE","NV","NH","NJ",
  "NM","NY","NC","ND","OH","OK","OR","PA","RI","SC","SD","TN","TX","UT","VT",
  "VA","WA","WV","WI","WY","DC",
];

interface FormData {
  orgType: string;
  legalName: string;
  dbaName: string;
  address1: string;
  address2: string;
  city: string;
  state: string;
  zip: string;
  naicCode: string;
  npn: string;
  foundingAdminEmail: string;
}

const initialForm: FormData = {
  orgType: "",
  legalName: "",
  dbaName: "",
  address1: "",
  address2: "",
  city: "",
  state: "",
  zip: "",
  naicCode: "",
  npn: "",
  foundingAdminEmail: "",
};

export default function AdminOrgsPage() {
  const [form, setForm] = useState<FormData>(initialForm);
  const [submitting, setSubmitting] = useState(false);

  function update(field: keyof FormData, value: string) {
    setForm((prev) => ({ ...prev, [field]: value }));
  }

  const canSubmit = !!form.orgType && !!form.legalName;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);

    const { data, error } = await apiFetch<{
      orgId: string;
      verificationStatus: string;
      foundingAdminInvited: boolean;
    }>("/orgs/signup", {
      method: "POST",
      body: JSON.stringify({
        orgType: form.orgType,
        legalName: form.legalName.trim(),
        dbaName: form.dbaName.trim() || undefined,
        address1: form.address1.trim() || undefined,
        address2: form.address2.trim() || undefined,
        city: form.city.trim() || undefined,
        state: form.state || undefined,
        zip: form.zip.trim() || undefined,
        naicCode: form.naicCode.trim() || undefined,
        npn: form.npn.trim() || undefined,
        foundingAdminEmail: form.foundingAdminEmail.trim() || undefined,
      }),
    });

    setSubmitting(false);

    if (data) {
      const msg = data.foundingAdminInvited
        ? `Organization created. Invitation sent to ${form.foundingAdminEmail}.`
        : "Organization created successfully.";
      toast.success(msg);
      setForm(initialForm);
    } else {
      toast.error(error?.message ?? "Failed to create organization");
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">
          Create Organization
        </h1>
        <p className="text-muted-foreground text-sm">
          Set up a new surety company or agency and optionally invite their
          first admin.
        </p>
      </div>

      <form onSubmit={handleSubmit}>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Organization Details</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Organization Type *</Label>
                <Select
                  value={form.orgType}
                  onValueChange={(v) => update("orgType", v)}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select type" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="carrier">Surety Carrier</SelectItem>
                    <SelectItem value="agency">Agency</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Legal Name *</Label>
                <Input
                  placeholder="e.g. ABC Surety Company"
                  value={form.legalName}
                  onChange={(e) => update("legalName", e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label>DBA Name</Label>
                <Input
                  placeholder="Doing business as (optional)"
                  value={form.dbaName}
                  onChange={(e) => update("dbaName", e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label>
                  {form.orgType === "carrier" ? "NAIC Code" : "NPN Number"}
                </Label>
                <Input
                  placeholder={
                    form.orgType === "carrier"
                      ? "e.g. 12345"
                      : "e.g. 9876543"
                  }
                  value={form.orgType === "carrier" ? form.naicCode : form.npn}
                  onChange={(e) =>
                    update(
                      form.orgType === "carrier" ? "naicCode" : "npn",
                      e.target.value
                    )
                  }
                />
              </div>
            </div>

            <Separator />

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="col-span-full space-y-2">
                <Label>Address Line 1</Label>
                <Input
                  placeholder="Street address"
                  value={form.address1}
                  onChange={(e) => update("address1", e.target.value)}
                />
              </div>
              <div className="col-span-full space-y-2">
                <Label>Address Line 2</Label>
                <Input
                  placeholder="Suite, floor, etc."
                  value={form.address2}
                  onChange={(e) => update("address2", e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label>City</Label>
                <Input
                  value={form.city}
                  onChange={(e) => update("city", e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label>State</Label>
                <Select
                  value={form.state}
                  onValueChange={(v) => update("state", v)}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select state" />
                  </SelectTrigger>
                  <SelectContent>
                    {US_STATES.map((s) => (
                      <SelectItem key={s} value={s}>
                        {s}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>ZIP Code</Label>
                <Input
                  placeholder="e.g. 30301"
                  value={form.zip}
                  onChange={(e) => update("zip", e.target.value)}
                />
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="mt-4">
          <CardHeader>
            <CardTitle className="text-base">
              Founding Admin (Optional)
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            <p className="text-sm text-muted-foreground">
              Invite the organization&apos;s first admin. They&apos;ll receive
              an email to set up their account and can then invite their own
              team members and agents.
            </p>
            <div className="max-w-md space-y-2">
              <Label>Admin Email</Label>
              <Input
                type="email"
                placeholder="admin@suretycompany.com"
                value={form.foundingAdminEmail}
                onChange={(e) => update("foundingAdminEmail", e.target.value)}
              />
            </div>
          </CardContent>
        </Card>

        <div className="flex justify-end mt-4">
          <Button type="submit" disabled={submitting || !canSubmit}>
            {submitting ? "Creating..." : "Create Organization"}
          </Button>
        </div>
      </form>
    </div>
  );
}
