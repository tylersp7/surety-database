"use client";

import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";

export default function DisputePage() {
  const [submitterName, setSubmitterName] = useState("");
  const [submitterEmail, setSubmitterEmail] = useState("");
  const [reportId, setReportId] = useState("");
  const [relationship, setRelationship] = useState("");
  const [statement, setStatement] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");

    if (!submitterName.trim() || !submitterEmail.trim() || !statement.trim()) {
      setError("Name, email, and statement are required.");
      return;
    }

    if (statement.trim().length < 10) {
      setError("Statement must be at least 10 characters.");
      return;
    }

    setSubmitting(true);

    try {
      const res = await fetch("/api/v1/disputes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          submitterName: submitterName.trim(),
          submitterEmail: submitterEmail.trim(),
          reportId: reportId.trim() || undefined,
          relationshipToPrincipal: relationship.trim() || undefined,
          statement: statement.trim(),
        }),
      });

      if (!res.ok) {
        const data = await res.json();
        setError(data.error?.message ?? "Failed to submit dispute");
      } else {
        setSubmitted(true);
      }
    } catch {
      setError("Network error. Please try again.");
    }

    setSubmitting(false);
  }

  if (submitted) {
    return (
      <div className="min-h-screen flex flex-col">
        <header className="border-b px-6 py-4">
          <h1 className="text-xl font-bold">Submit a Dispute</h1>
        </header>
        <main className="flex-1 max-w-2xl mx-auto px-6 py-12">
          <Card>
            <CardContent className="py-12 text-center space-y-4">
              <Badge variant="default" className="text-sm px-4 py-1">
                Submitted
              </Badge>
              <h2 className="text-xl font-semibold">
                Dispute Received
              </h2>
              <p className="text-muted-foreground">
                Your dispute has been submitted and will be reviewed by the
                reporting organization. You will be contacted at{" "}
                <strong>{submitterEmail}</strong> with updates.
              </p>
              <p className="text-xs text-muted-foreground">
                Please allow up to 30 business days for a resolution.
              </p>
            </CardContent>
          </Card>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col">
      <header className="border-b px-6 py-4">
        <h1 className="text-xl font-bold">Submit a Dispute</h1>
      </header>
      <main className="flex-1 max-w-2xl mx-auto px-6 py-12">
        <p className="text-muted-foreground mb-8">
          If you believe a report about you or your business is inaccurate, you
          may submit a dispute. No account is required. Your dispute will be
          forwarded to the reporting organization for review.
        </p>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Dispute Details</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="name">Your Full Name *</Label>
                  <Input
                    id="name"
                    placeholder="Jane Doe"
                    value={submitterName}
                    onChange={(e) => setSubmitterName(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="email">Your Email *</Label>
                  <Input
                    id="email"
                    type="email"
                    placeholder="jane@example.com"
                    value={submitterEmail}
                    onChange={(e) => setSubmitterEmail(e.target.value)}
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="reportId">Report ID (if known)</Label>
                  <Input
                    id="reportId"
                    placeholder="e.g. abc12345-..."
                    value={reportId}
                    onChange={(e) => setReportId(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="relationship">
                    Your Relationship to the Principal
                  </Label>
                  <Input
                    id="relationship"
                    placeholder="e.g. Owner, Officer, Attorney"
                    value={relationship}
                    onChange={(e) => setRelationship(e.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="statement">Statement *</Label>
                <Textarea
                  id="statement"
                  placeholder="Describe why you believe the report is inaccurate. Include any relevant details, dates, or documentation references..."
                  value={statement}
                  onChange={(e) => setStatement(e.target.value)}
                  rows={6}
                  required
                />
                <p className="text-xs text-muted-foreground">
                  {statement.length} / 5,000 characters
                </p>
              </div>

              {error && (
                <p className="text-sm text-destructive">{error}</p>
              )}

              <div className="flex justify-end">
                <Button
                  type="submit"
                  disabled={submitting}
                >
                  {submitting ? "Submitting..." : "Submit Dispute"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        <p className="text-xs text-muted-foreground mt-6">
          By submitting this dispute, you affirm that the information provided
          is true and accurate to the best of your knowledge. Disputes are
          reviewed under our Fair Credit Reporting Act (FCRA) compliance
          procedures.
        </p>
      </main>
    </div>
  );
}
