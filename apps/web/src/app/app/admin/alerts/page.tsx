"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api-client";

// ─── Types ──────────────────────────────────────────────

interface Alert {
  id: string;
  status: string;
  createdAt: string;
  newPrincipalId: string | null;
  newPrincipalName: string;
  oldPrincipalId: string | null;
  oldPrincipalName: string;
  score: number;
  reasons: string[];
}

interface AlertsResponse {
  alerts: Alert[];
}

// ─── Helpers ────────────────────────────────────────────

function scoreVariant(score: number): "default" | "secondary" | "destructive" {
  if (score >= 60) return "destructive";
  if (score >= 31) return "default";
  return "secondary";
}

function scoreLabel(score: number): string {
  if (score >= 60) return "High Risk";
  if (score >= 31) return "Medium Risk";
  return "Low Risk";
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

// ─── Component ──────────────────────────────────────────

export default function AlertsPage() {
  const [loading, setLoading] = useState(true);
  const [alerts, setAlerts] = useState<Alert[]>([]);

  useEffect(() => {
    apiFetch<AlertsResponse>("/admin/alerts").then(({ data }) => {
      if (data) setAlerts(data.alerts);
      setLoading(false);
    });
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">
          Suspicious Entity Alerts
        </h1>
        <p className="text-muted-foreground text-sm">
          Flagged principal matches that may indicate evasion or identity reuse.
        </p>
      </div>

      {/* Summary */}
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          {loading
            ? "Loading..."
            : `${alerts.length} alert${alerts.length !== 1 ? "s" : ""}`}
        </p>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            setLoading(true);
            apiFetch<AlertsResponse>("/admin/alerts").then(({ data }) => {
              if (data) setAlerts(data.alerts);
              setLoading(false);
            });
          }}
        >
          Refresh
        </Button>
      </div>

      {/* Alert Cards */}
      {loading ? (
        <p className="text-sm text-muted-foreground">Loading...</p>
      ) : alerts.length === 0 ? (
        <Card>
          <CardContent className="py-8 text-center">
            <p className="text-sm text-muted-foreground">
              No suspicious entity alerts found.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {alerts.map((alert) => (
            <Card key={alert.id}>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardTitle className="text-base">
                    Potential Match Detected
                  </CardTitle>
                  <div className="flex items-center gap-2">
                    <Badge variant={scoreVariant(alert.score)}>
                      Score: {alert.score} -- {scoreLabel(alert.score)}
                    </Badge>
                  </div>
                </div>
                <p className="text-xs text-muted-foreground">
                  {formatDate(alert.createdAt)}
                </p>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
                  <div className="space-y-1">
                    <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                      New Principal
                    </p>
                    {alert.newPrincipalId ? (
                      <Link
                        href={`/app/principals/${alert.newPrincipalId}`}
                        className="text-sm font-medium text-primary hover:underline"
                      >
                        {alert.newPrincipalName}
                      </Link>
                    ) : (
                      <p className="text-sm font-medium">
                        {alert.newPrincipalName}
                      </p>
                    )}
                  </div>
                  <div className="space-y-1">
                    <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                      Existing Principal
                    </p>
                    {alert.oldPrincipalId ? (
                      <Link
                        href={`/app/principals/${alert.oldPrincipalId}`}
                        className="text-sm font-medium text-primary hover:underline"
                      >
                        {alert.oldPrincipalName}
                      </Link>
                    ) : (
                      <p className="text-sm font-medium">
                        {alert.oldPrincipalName}
                      </p>
                    )}
                  </div>
                </div>

                {alert.reasons.length > 0 && (
                  <div className="space-y-1">
                    <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                      Reasons
                    </p>
                    <ul className="list-disc list-inside space-y-0.5">
                      {alert.reasons.map((reason, i) => (
                        <li key={i} className="text-sm text-muted-foreground">
                          {reason}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
