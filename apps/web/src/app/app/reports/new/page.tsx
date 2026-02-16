"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Progress } from "@/components/ui/progress";
import { toast } from "sonner";
import { Plus, X } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import {
  BondType,
  EventType,
  NARRATIVE_MAX_LENGTH,
  formatCents,
  parseDollarsToCents,
} from "@surety/shared";

const US_STATES = [
  "AL","AK","AZ","AR","CA","CO","CT","DE","FL","GA","HI","ID","IL","IN","IA",
  "KS","KY","LA","ME","MD","MA","MI","MN","MS","MO","MT","NE","NV","NH","NJ",
  "NM","NY","NC","ND","OH","OK","OR","PA","RI","SC","SD","TN","TX","UT","VT",
  "VA","WA","WV","WI","WY","DC",
];

const STEPS = [
  "Principal",
  "Event Details",
  "Amounts",
  "Narrative",
  "Review",
];

const RELATIONSHIP_OPTIONS = [
  "owner",
  "spouse",
  "partner",
  "officer",
  "registered_agent",
  "guarantor",
  "director",
] as const;

function formatEnum(val: string) {
  return val.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

interface Associate {
  name: string;
  relationship: string;
  ssnLastFour: string;
}

interface FormData {
  // Step 1: Principal
  principalName: string;
  principalType: "business" | "individual";
  principalState: string;
  licenseNumber: string;
  licenseState: string;
  aliases: string;
  // Step 1: Identifiers (anti-evasion)
  ssnLastFour: string;
  fein: string;
  phoneNumber: string;
  dateOfBirth: string;
  spouseName: string;
  associates: Associate[];
  // Step 1: Address
  address1: string;
  address2: string;
  addressCity: string;
  addressState: string;
  addressZip: string;
  // Step 2: Event
  bondType: string;
  eventType: string;
  jurisdictionState: string;
  eventDate: string;
  // Step 3: Amounts
  bondAmount: string;
  claimPaid: string;
  outstandingBalance: string;
  bondNumber: string;
  internalClaimId: string;
  // Step 4: Narrative
  narrative: string;
  attestation: boolean;
}

const initialForm: FormData = {
  principalName: "",
  principalType: "business",
  principalState: "",
  licenseNumber: "",
  licenseState: "",
  aliases: "",
  ssnLastFour: "",
  fein: "",
  phoneNumber: "",
  dateOfBirth: "",
  spouseName: "",
  associates: [],
  address1: "",
  address2: "",
  addressCity: "",
  addressState: "",
  addressZip: "",
  bondType: "",
  eventType: "",
  jurisdictionState: "",
  eventDate: "",
  bondAmount: "",
  claimPaid: "",
  outstandingBalance: "",
  bondNumber: "",
  internalClaimId: "",
  narrative: "",
  attestation: false,
};

export default function NewReportPage() {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [form, setForm] = useState<FormData>(initialForm);
  const [submitting, setSubmitting] = useState(false);

  function update(field: keyof FormData, value: string | boolean) {
    setForm((prev) => ({ ...prev, [field]: value }));
  }

  function updateAssociates(associates: Associate[]) {
    setForm((prev) => ({ ...prev, associates }));
  }

  function canAdvance(): boolean {
    switch (step) {
      case 0: {
        const base = !!form.principalName && !!form.principalState;
        if (form.principalType === "individual") {
          return base && /^\d{4}$/.test(form.ssnLastFour);
        }
        return base;
      }
      case 1:
        return !!form.bondType && !!form.eventType && !!form.jurisdictionState && !!form.eventDate;
      case 2:
        return true; // amounts are optional
      case 3:
        return form.attestation;
      case 4:
        return true;
      default:
        return false;
    }
  }

  async function handleSubmit() {
    setSubmitting(true);
    const identifiers = form.licenseNumber
      ? [{ idType: "contractor_license", idValue: form.licenseNumber, idState: form.licenseState || undefined }]
      : undefined;
    const aliasList = form.aliases
      .split(",")
      .map((a) => a.trim())
      .filter(Boolean);

    const validAssociates = form.associates
      .filter((a) => a.name.trim())
      .map((a) => ({
        name: a.name.trim(),
        relationship: a.relationship,
        ssnLastFour: a.ssnLastFour || undefined,
      }));

    const { data, error } = await apiFetch<{ reportId: string }>("/reports", {
      method: "POST",
      body: JSON.stringify({
        principal: {
          principalType: form.principalType,
          canonicalName: form.principalName,
          state: form.principalState,
          identifiers,
          aliases: aliasList.length > 0 ? aliasList : undefined,
          ssnLastFour: form.ssnLastFour || undefined,
          fein: form.fein || undefined,
          phoneNumber: form.phoneNumber || undefined,
          dateOfBirth: form.dateOfBirth || undefined,
          spouseName: form.spouseName || undefined,
          associates: validAssociates.length > 0 ? validAssociates : undefined,
          address1: form.address1 || undefined,
          address2: form.address2 || undefined,
          city: form.addressCity || undefined,
          addressState: form.addressState || undefined,
          zip: form.addressZip || undefined,
        },
        bondType: form.bondType,
        eventType: form.eventType,
        jurisdictionState: form.jurisdictionState,
        eventDate: form.eventDate,
        bondAmountCents: form.bondAmount ? parseDollarsToCents(form.bondAmount) : undefined,
        claimPaidCents: form.claimPaid ? parseDollarsToCents(form.claimPaid) : undefined,
        outstandingBalanceCents: form.outstandingBalance ? parseDollarsToCents(form.outstandingBalance) : undefined,
        narrativeSummary: form.narrative || undefined,
        bondNumber: form.bondNumber || undefined,
        internalClaimId: form.internalClaimId || undefined,
        attestation: true,
      }),
    });

    setSubmitting(false);

    if (data) {
      toast.success("Report created as draft");
      router.push(`/app/reports/${data.reportId}`);
    } else {
      toast.error(error?.message ?? "Failed to create report");
    }
  }

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Create Report</h1>
        <p className="text-muted-foreground text-sm">
          Step {step + 1} of {STEPS.length}: {STEPS[step]}
        </p>
      </div>

      {/* Progress */}
      <div className="space-y-2">
        <div className="flex justify-between text-xs text-muted-foreground">
          {STEPS.map((s, i) => (
            <span key={s} className={i <= step ? "font-medium text-foreground" : ""}>
              {s}
            </span>
          ))}
        </div>
        <Progress value={((step + 1) / STEPS.length) * 100} />
      </div>

      {/* Form Steps */}
      <Card>
        <CardContent className="pt-6 space-y-4">
          {step === 0 && (
            <StepPrincipal form={form} update={update} updateAssociates={updateAssociates} />
          )}
          {step === 1 && (
            <StepEventDetails form={form} update={update} />
          )}
          {step === 2 && (
            <StepAmounts form={form} update={update} />
          )}
          {step === 3 && (
            <StepNarrative form={form} update={update} />
          )}
          {step === 4 && (
            <StepReview form={form} />
          )}
        </CardContent>
      </Card>

      {/* Navigation */}
      <div className="flex justify-between">
        <Button
          variant="outline"
          onClick={() => setStep((s) => s - 1)}
          disabled={step === 0}
        >
          Back
        </Button>
        {step < STEPS.length - 1 ? (
          <Button onClick={() => setStep((s) => s + 1)} disabled={!canAdvance()}>
            Continue
          </Button>
        ) : (
          <Button onClick={handleSubmit} disabled={submitting || !form.attestation}>
            {submitting ? "Submitting..." : "Create Draft Report"}
          </Button>
        )}
      </div>
    </div>
  );
}

// ─── Step Components ────────────────────────────────────

function StepPrincipal({
  form,
  update,
  updateAssociates,
}: {
  form: FormData;
  update: (k: keyof FormData, v: string | boolean) => void;
  updateAssociates: (associates: Associate[]) => void;
}) {
  function addAssociate() {
    if (form.associates.length >= 5) return;
    updateAssociates([...form.associates, { name: "", relationship: "owner", ssnLastFour: "" }]);
  }

  function removeAssociate(index: number) {
    updateAssociates(form.associates.filter((_, i) => i !== index));
  }

  function updateAssociate(index: number, field: keyof Associate, value: string) {
    const updated = form.associates.map((a, i) =>
      i === index ? { ...a, [field]: value } : a
    );
    updateAssociates(updated);
  }

  return (
    <>
      {/* Step guidance callout */}
      <div className="text-sm text-muted-foreground bg-muted/30 border rounded-md p-3 mb-4">
        <p>Report the principal&apos;s legal name exactly as it appears on the bond. Add every known alias, DBA, or prior business name — this data helps catch contractors who re-incorporate to avoid detection.</p>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div className="col-span-2 space-y-2">
          <Label>Principal / Business Name *</Label>
          <Input
            placeholder="e.g. Acme Construction LLC"
            value={form.principalName}
            onChange={(e) => update("principalName", e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label>Type</Label>
          <Select value={form.principalType} onValueChange={(v) => update("principalType", v)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="business">Business</SelectItem>
              <SelectItem value="individual">Individual</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label>State of Operation *</Label>
          <Select value={form.principalState} onValueChange={(v) => update("principalState", v)}>
            <SelectTrigger><SelectValue placeholder="Select state" /></SelectTrigger>
            <SelectContent>
              {US_STATES.map((s) => (
                <SelectItem key={s} value={s}>{s}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <Separator />
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label>License Number (optional)</Label>
          <Input
            placeholder="e.g. CL-123456"
            value={form.licenseNumber}
            onChange={(e) => update("licenseNumber", e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label>License State</Label>
          <Select value={form.licenseState} onValueChange={(v) => update("licenseState", v)}>
            <SelectTrigger><SelectValue placeholder="Select state" /></SelectTrigger>
            <SelectContent>
              {US_STATES.map((s) => (
                <SelectItem key={s} value={s}>{s}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="space-y-2">
        <Label>Known Aliases (comma-separated, optional)</Label>
        <Input
          placeholder='e.g. "Acme Plumbing", "ACME Constr"'
          value={form.aliases}
          onChange={(e) => update("aliases", e.target.value)}
        />
      </div>

      {/* Identifiers Section */}
      <Separator />
      <div className="text-sm text-muted-foreground bg-blue-50/5 border rounded-md p-4 mb-2">
        <p>Identifiers are the most powerful tool for catching evasion. Contractors who default often re-incorporate under a new business name — but their SSN, FEIN, and phone number usually stay the same.</p>
      </div>

      <div className="grid grid-cols-2 gap-4">
        {form.principalType === "business" && (
          <div className="space-y-2">
            <Label>Federal EIN (optional)</Label>
            <Input
              placeholder="XX-XXXXXXX"
              value={form.fein}
              onChange={(e) => update("fein", e.target.value)}
            />
            <p className="text-xs text-muted-foreground">Matches across entities even when business names differ</p>
          </div>
        )}
        {form.principalType === "individual" && (
          <div className="space-y-2">
            <Label>SSN Last 4 Digits *</Label>
            <Input
              placeholder="1234"
              maxLength={4}
              value={form.ssnLastFour}
              onChange={(e) => {
                const val = e.target.value.replace(/\D/g, "").slice(0, 4);
                update("ssnLastFour", val);
              }}
            />
            <p className="text-xs text-muted-foreground">Encrypted at rest. Used only for matching, never displayed in full. Required for individuals.</p>
          </div>
        )}
        <div className="space-y-2">
          <Label>Phone Number (optional)</Label>
          <Input
            placeholder="(555) 123-4567"
            value={form.phoneNumber}
            onChange={(e) => update("phoneNumber", e.target.value)}
          />
        </div>
        {form.principalType === "individual" && (
          <div className="space-y-2">
            <Label>Date of Birth (optional)</Label>
            <Input
              type="date"
              value={form.dateOfBirth}
              onChange={(e) => update("dateOfBirth", e.target.value)}
            />
          </div>
        )}
      </div>

      {/* Spouse Field */}
      {form.principalType === "individual" && (
        <>
          <div className="space-y-2">
            <Label>Spouse Name (optional)</Label>
            <Input
              placeholder="e.g. Jane Doe"
              value={form.spouseName}
              onChange={(e) => update("spouseName", e.target.value)}
            />
            <p className="text-xs text-muted-foreground">Catches evasion via family fronts — when a defaulted contractor opens a new entity under a spouse&apos;s name</p>
          </div>
        </>
      )}

      {/* Associates Section */}
      <Separator />
      <div className="text-sm text-muted-foreground bg-muted/30 border rounded-md p-3 mb-2">
        <p>Known Associates — Who else is involved? Contractors often operate through family members or business partners after a default. Including owners, officers, spouses, and guarantors helps the entire surety community detect evasion.</p>
      </div>

      <div className="space-y-3">
        {form.associates.map((associate, index) => (
          <div key={index} className="grid grid-cols-[1fr_1fr_auto_auto] gap-2 items-end">
            <div className="space-y-1">
              <Label className="text-xs">Name *</Label>
              <Input
                placeholder="Associate name"
                value={associate.name}
                onChange={(e) => updateAssociate(index, "name", e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Relationship</Label>
              <Select
                value={associate.relationship}
                onValueChange={(v) => updateAssociate(index, "relationship", v)}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {RELATIONSHIP_OPTIONS.map((r) => (
                    <SelectItem key={r} value={r}>{formatEnum(r)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">SSN Last 4</Label>
              <Input
                placeholder="1234"
                maxLength={4}
                className="w-20"
                value={associate.ssnLastFour}
                onChange={(e) => {
                  const val = e.target.value.replace(/\D/g, "").slice(0, 4);
                  updateAssociate(index, "ssnLastFour", val);
                }}
              />
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => removeAssociate(index)}
              className="text-muted-foreground hover:text-destructive"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        ))}
        {form.associates.length < 5 && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={addAssociate}
            className="mt-1"
          >
            <Plus className="h-4 w-4 mr-1" />
            Add Associate
          </Button>
        )}
      </div>

      {/* Address Section */}
      <Separator />
      <div className="text-sm text-muted-foreground bg-muted/30 border rounded-md p-3 mb-2">
        <p>Principal&apos;s business address helps detect contractors who share office space across multiple entities — a common shell company pattern.</p>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div className="col-span-2 space-y-2">
          <Label>Street Address (optional)</Label>
          <Input
            placeholder="123 Main St"
            value={form.address1}
            onChange={(e) => update("address1", e.target.value)}
          />
        </div>
        <div className="col-span-2 space-y-2">
          <Label>Address Line 2 (optional)</Label>
          <Input
            placeholder="Suite 200"
            value={form.address2}
            onChange={(e) => update("address2", e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label>City (optional)</Label>
          <Input
            placeholder="Springfield"
            value={form.addressCity}
            onChange={(e) => update("addressCity", e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label>State (optional)</Label>
          <Select value={form.addressState} onValueChange={(v) => update("addressState", v)}>
            <SelectTrigger><SelectValue placeholder="Select state" /></SelectTrigger>
            <SelectContent>
              {US_STATES.map((s) => (
                <SelectItem key={s} value={s}>{s}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label>ZIP Code (optional)</Label>
          <Input
            placeholder="62704"
            value={form.addressZip}
            onChange={(e) => update("addressZip", e.target.value)}
            maxLength={10}
          />
        </div>
      </div>
    </>
  );
}

function StepEventDetails({
  form,
  update,
}: {
  form: FormData;
  update: (k: keyof FormData, v: string | boolean) => void;
}) {
  return (
    <>
      {/* Step guidance callout */}
      <div className="text-sm text-muted-foreground bg-muted/30 border rounded-md p-3 mb-4">
        <p>Select the specific event type that matches your records. Accurate classification helps the surety community assess risk.</p>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label>Bond Type *</Label>
          <Select value={form.bondType} onValueChange={(v) => update("bondType", v)}>
            <SelectTrigger><SelectValue placeholder="Select bond type" /></SelectTrigger>
            <SelectContent>
              {Object.values(BondType).map((bt) => (
                <SelectItem key={bt} value={bt}>{formatEnum(bt)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label>Event Type *</Label>
          <Select value={form.eventType} onValueChange={(v) => update("eventType", v)}>
            <SelectTrigger><SelectValue placeholder="Select event type" /></SelectTrigger>
            <SelectContent>
              {Object.values(EventType).map((et) => (
                <SelectItem key={et} value={et}>{formatEnum(et)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label>Jurisdiction State *</Label>
          <Select value={form.jurisdictionState} onValueChange={(v) => update("jurisdictionState", v)}>
            <SelectTrigger><SelectValue placeholder="Select state" /></SelectTrigger>
            <SelectContent>
              {US_STATES.map((s) => (
                <SelectItem key={s} value={s}>{s}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label>Event Date *</Label>
          <Input
            type="date"
            value={form.eventDate}
            onChange={(e) => update("eventDate", e.target.value)}
          />
        </div>
      </div>
    </>
  );
}

function StepAmounts({
  form,
  update,
}: {
  form: FormData;
  update: (k: keyof FormData, v: string | boolean) => void;
}) {
  return (
    <>
      <div className="grid grid-cols-3 gap-4">
        <div className="space-y-2">
          <Label>Bond Amount (Penal Sum)</Label>
          <Input
            type="number"
            step="0.01"
            placeholder="50000.00"
            value={form.bondAmount}
            onChange={(e) => update("bondAmount", e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label>Claim Paid</Label>
          <Input
            type="number"
            step="0.01"
            placeholder="25000.00"
            value={form.claimPaid}
            onChange={(e) => update("claimPaid", e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label>Outstanding Balance</Label>
          <Input
            type="number"
            step="0.01"
            placeholder="0.00"
            value={form.outstandingBalance}
            onChange={(e) => update("outstandingBalance", e.target.value)}
          />
        </div>
      </div>
      <Separator />
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label>Bond Number (optional)</Label>
          <Input
            placeholder="e.g. PB-998877"
            value={form.bondNumber}
            onChange={(e) => update("bondNumber", e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label>Internal Claim ID (optional)</Label>
          <Input
            placeholder="e.g. CLM-2024-00421"
            value={form.internalClaimId}
            onChange={(e) => update("internalClaimId", e.target.value)}
          />
        </div>
      </div>
    </>
  );
}

function StepNarrative({
  form,
  update,
}: {
  form: FormData;
  update: (k: keyof FormData, v: string | boolean) => void;
}) {
  return (
    <>
      {/* Step guidance callout */}
      <div className="text-sm text-muted-foreground bg-muted/30 border rounded-md p-3 mb-4">
        <p>Include key details: timeline of events, parties involved, amounts at stake, and any supporting evidence references. Thorough narratives help other sureties make informed underwriting decisions.</p>
      </div>

      <div className="space-y-2">
        <Label>Narrative Summary (optional)</Label>
        <Textarea
          placeholder="Brief, factual summary of the event..."
          value={form.narrative}
          onChange={(e) => update("narrative", e.target.value)}
          maxLength={NARRATIVE_MAX_LENGTH}
          rows={5}
        />
        <p className="text-xs text-muted-foreground text-right">
          {form.narrative.length}/{NARRATIVE_MAX_LENGTH}
        </p>
      </div>
      <Separator />
      <div className="flex items-start gap-3 p-4 border rounded-md bg-muted/30">
        <input
          type="checkbox"
          id="attestation"
          checked={form.attestation}
          onChange={(e) => update("attestation", e.target.checked)}
          className="mt-1"
        />
        <label htmlFor="attestation" className="text-sm leading-relaxed">
          <strong>Attestation:</strong> I attest that this report is accurate, based on internal records, and that I am authorized to submit it on behalf of my organization.
        </label>
      </div>
    </>
  );
}

function StepReview({ form }: { form: FormData }) {
  const validAssociates = form.associates.filter((a) => a.name.trim());

  return (
    <div className="space-y-4">
      <div>
        <h3 className="font-semibold mb-2">Principal</h3>
        <div className="text-sm space-y-1">
          <p><span className="text-muted-foreground">Name:</span> {form.principalName}</p>
          <p><span className="text-muted-foreground">State:</span> {form.principalState}</p>
          <p><span className="text-muted-foreground">Type:</span> {formatEnum(form.principalType)}</p>
          {form.licenseNumber && (
            <p><span className="text-muted-foreground">License:</span> {form.licenseNumber} ({form.licenseState})</p>
          )}
          {form.ssnLastFour && (
            <p><span className="text-muted-foreground">SSN Last 4:</span> ****{form.ssnLastFour}</p>
          )}
          {form.fein && (
            <p><span className="text-muted-foreground">FEIN:</span> {form.fein}</p>
          )}
          {form.phoneNumber && (
            <p><span className="text-muted-foreground">Phone:</span> {form.phoneNumber}</p>
          )}
          {form.dateOfBirth && (
            <p><span className="text-muted-foreground">Date of Birth:</span> {form.dateOfBirth}</p>
          )}
          {form.spouseName && (
            <p><span className="text-muted-foreground">Spouse:</span> {form.spouseName}</p>
          )}
          {form.aliases && (
            <p><span className="text-muted-foreground">Aliases:</span> {form.aliases}</p>
          )}
          {form.address1 && (
            <p><span className="text-muted-foreground">Address:</span> {form.address1}{form.address2 ? `, ${form.address2}` : ""}</p>
          )}
          {(form.addressCity || form.addressState || form.addressZip) && (
            <p><span className="text-muted-foreground">City/State/ZIP:</span> {[form.addressCity, form.addressState, form.addressZip].filter(Boolean).join(", ")}</p>
          )}
        </div>
      </div>

      {/* Associates in review */}
      {validAssociates.length > 0 && (
        <>
          <Separator />
          <div>
            <h3 className="font-semibold mb-2">Associates</h3>
            <div className="text-sm space-y-1">
              {validAssociates.map((a, i) => (
                <p key={i}>
                  <span className="text-muted-foreground">{formatEnum(a.relationship)}:</span>{" "}
                  {a.name}
                  {a.ssnLastFour && <span className="text-muted-foreground ml-1">(SSN: ****{a.ssnLastFour})</span>}
                </p>
              ))}
            </div>
          </div>
        </>
      )}

      <Separator />
      <div>
        <h3 className="font-semibold mb-2">Event</h3>
        <div className="text-sm space-y-1">
          <p><span className="text-muted-foreground">Bond Type:</span> {formatEnum(form.bondType)}</p>
          <p><span className="text-muted-foreground">Event Type:</span> {formatEnum(form.eventType)}</p>
          <p><span className="text-muted-foreground">State:</span> {form.jurisdictionState}</p>
          <p><span className="text-muted-foreground">Date:</span> {form.eventDate}</p>
        </div>
      </div>
      <Separator />
      <div>
        <h3 className="font-semibold mb-2">Amounts</h3>
        <div className="text-sm space-y-1">
          {form.bondAmount && (
            <p><span className="text-muted-foreground">Bond Amount:</span> {formatCents(parseDollarsToCents(form.bondAmount))}</p>
          )}
          {form.claimPaid && (
            <p><span className="text-muted-foreground">Claim Paid:</span> {formatCents(parseDollarsToCents(form.claimPaid))}</p>
          )}
          {form.outstandingBalance && (
            <p><span className="text-muted-foreground">Outstanding:</span> {formatCents(parseDollarsToCents(form.outstandingBalance))}</p>
          )}
          {!form.bondAmount && !form.claimPaid && !form.outstandingBalance && (
            <p className="text-muted-foreground">No amounts specified</p>
          )}
        </div>
      </div>
      {form.narrative && (
        <>
          <Separator />
          <div>
            <h3 className="font-semibold mb-2">Narrative</h3>
            <p className="text-sm whitespace-pre-wrap">{form.narrative}</p>
          </div>
        </>
      )}
      <Separator />
      <div className="flex items-center gap-2">
        <Badge variant={form.attestation ? "default" : "destructive"}>
          {form.attestation ? "Attested" : "Not Attested"}
        </Badge>
        <span className="text-sm text-muted-foreground">
          {form.attestation
            ? "You have confirmed this report is accurate."
            : "You must attest before submitting."}
        </span>
      </div>
    </div>
  );
}
