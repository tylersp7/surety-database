"use client";

import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import {
  Shield,
  Building2,
  FileText,
  Search,
  CreditCard,
  AlertTriangle,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";

interface MetricsResponse {
  orgs: {
    byVerificationStatus: Record<string, number>;
    byOnboardingStep: Record<string, number>;
  };
  reports: { byStatus: Record<string, number> };
  disputes: { byStatus: Record<string, number> };
  subscriptions: { byPlan: Record<string, number> };
  searches: { last24h: number; last7d: number; last30d: number };
}

function sumValues(obj: Record<string, number>): number {
  return Object.values(obj).reduce((a, b) => a + b, 0);
}

export default function AdminDashboardPage() {
  const [loading, setLoading] = useState(true);
  const [metrics, setMetrics] = useState<MetricsResponse | null>(null);

  useEffect(() => {
    apiFetch<MetricsResponse>("/admin/metrics").then(({ data }) => {
      if (data) setMetrics(data);
      setLoading(false);
    });
  }, []);

  const totalOrgs = metrics ? sumValues(metrics.orgs.byVerificationStatus) : 0;
  const pendingVerifications = metrics?.orgs.byVerificationStatus.pending ?? 0;
  const publishedReports = (metrics?.reports.byStatus.published ?? 0) + (metrics?.reports.byStatus.amended ?? 0);
  const activeSubscriptions = metrics ? sumValues(metrics.subscriptions.byPlan) : 0;
  const searches24h = metrics?.searches.last24h ?? 0;
  const openDisputes = metrics?.disputes.byStatus.open ?? 0;

  const stats = [
    { label: "Total Orgs", value: totalOrgs, icon: Building2 },
    { label: "Pending Verifications", value: pendingVerifications, icon: Shield },
    { label: "Published Reports", value: publishedReports, icon: FileText },
    { label: "Active Subscriptions", value: activeSubscriptions, icon: CreditCard },
    { label: "Searches (24h)", value: searches24h, icon: Search },
    { label: "Open Disputes", value: openDisputes, icon: AlertTriangle },
  ];

  const funnelSteps = [
    { key: "org_created", label: "Org Created" },
    { key: "verification_requested", label: "Verification Requested" },
    { key: "plan_selected", label: "Plan Selected" },
    { key: "active", label: "Active" },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">
          Platform Administration
        </h1>
        <p className="text-muted-foreground text-sm">
          System-wide metrics and management tools.
        </p>
      </div>

      {/* Stat Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
        {stats.map(({ label, value, icon: Icon }) => (
          <Card key={label}>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
                <Icon className="h-4 w-4" />
                {label}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">
                {loading ? "..." : value}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Onboarding Funnel */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Onboarding Funnel</CardTitle>
        </CardHeader>
        <CardContent>
          {loading || !metrics ? (
            <p className="text-sm text-muted-foreground">Loading...</p>
          ) : (
            <FunnelChart
              steps={funnelSteps.map((s) => ({
                label: s.label,
                count: metrics.orgs.byOnboardingStep[s.key] ?? 0,
              }))}
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function FunnelChart({ steps }: { steps: { label: string; count: number }[] }) {
  const maxCount = Math.max(...steps.map((s) => s.count), 1);

  return (
    <div className="space-y-3">
      {steps.map((step, i) => {
        const pct = (step.count / maxCount) * 100;
        return (
          <div key={step.label}>
            <div className="flex items-center justify-between mb-1">
              <span className="text-sm font-medium">{step.label}</span>
              <span className="text-sm text-muted-foreground tabular-nums">
                {step.count}
              </span>
            </div>
            <div className="h-7 w-full rounded bg-muted overflow-hidden">
              <div
                className="h-full rounded bg-primary transition-all duration-500"
                style={{ width: `${pct}%` }}
              />
            </div>
            {i < steps.length - 1 && <Separator className="mt-3" />}
          </div>
        );
      })}
    </div>
  );
}
