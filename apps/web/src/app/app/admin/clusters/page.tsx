"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { apiFetch } from "@/lib/api-client";

// ─── Types ──────────────────────────────────────────────

interface ClusterPrincipal {
  id: string;
  canonicalName: string;
  state: string | null;
  principalType: string;
  totalReports: number;
  paidClaimCount: number;
  createdAt: string;
}

interface Cluster {
  sharedAssociate: {
    name: string;
    nameNormalized: string;
    relationship: string;
  };
  principals: ClusterPrincipal[];
  principalCount: number;
  riskScore: number;
}

interface ClustersResponse {
  clusters: Cluster[];
  total: number;
}

// ─── Helpers ────────────────────────────────────────────

function formatEnum(val: string) {
  return val.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function riskScoreVariant(
  score: number
): "default" | "secondary" | "destructive" {
  if (score >= 60) return "destructive";
  if (score >= 31) return "default";
  return "secondary";
}

function riskScoreLabel(score: number): string {
  if (score >= 60) return "High Risk";
  if (score >= 31) return "Medium Risk";
  return "Low Risk";
}

// ─── Component ──────────────────────────────────────────

export default function ClustersPage() {
  const [type, setType] = useState("all");
  const [minShared, setMinShared] = useState("2");
  const [loading, setLoading] = useState(true);
  const [clusters, setClusters] = useState<Cluster[]>([]);
  const [total, setTotal] = useState(0);

  const fetchClusters = useCallback(async () => {
    setLoading(true);
    const { data } = await apiFetch<ClustersResponse>(
      `/admin/clusters?type=${type}&minShared=${minShared}`
    );
    if (data) {
      setClusters(data.clusters);
      setTotal(data.total);
    }
    setLoading(false);
  }, [type, minShared]);

  useEffect(() => {
    fetchClusters();
  }, [fetchClusters]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">
          Entity Clusters
        </h1>
        <p className="text-muted-foreground text-sm">
          Detect shell company patterns and shared associates across principals.
        </p>
      </div>

      {/* Filters */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Filters</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label>Associate Type</Label>
              <Select value={type} onValueChange={setType}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Types</SelectItem>
                  <SelectItem value="registered_agent">
                    Registered Agent
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Min Shared Principals</Label>
              <Select value={minShared} onValueChange={setMinShared}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="2">2</SelectItem>
                  <SelectItem value="3">3</SelectItem>
                  <SelectItem value="4">4</SelectItem>
                  <SelectItem value="5">5</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Results Summary */}
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          {loading
            ? "Searching..."
            : `Found ${total} cluster${total !== 1 ? "s" : ""}`}
        </p>
        <Button variant="outline" size="sm" onClick={fetchClusters}>
          Refresh
        </Button>
      </div>

      {/* Cluster Cards */}
      {loading ? (
        <p className="text-sm text-muted-foreground">Loading...</p>
      ) : clusters.length === 0 ? (
        <Card>
          <CardContent className="py-8 text-center">
            <p className="text-sm text-muted-foreground">
              No clusters found with the current filters.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {clusters.map((cluster) => {
            const key = `${cluster.sharedAssociate.nameNormalized}-${cluster.sharedAssociate.relationship}`;
            return (
              <Card key={key}>
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <div>
                      <CardTitle className="text-base">
                        {cluster.sharedAssociate.name}
                      </CardTitle>
                      <p className="text-sm text-muted-foreground mt-0.5">
                        {formatEnum(cluster.sharedAssociate.relationship)} --{" "}
                        {cluster.principalCount} connected principal
                        {cluster.principalCount !== 1 ? "s" : ""}
                      </p>
                    </div>
                    <Badge variant={riskScoreVariant(cluster.riskScore)}>
                      {cluster.riskScore} -- {riskScoreLabel(cluster.riskScore)}
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent>
                  <Separator className="mb-4" />
                  <div className="space-y-3">
                    {cluster.principals.map((p) => (
                      <div
                        key={p.id}
                        className="flex items-center justify-between gap-4"
                      >
                        <div className="min-w-0 flex-1">
                          <Link
                            href={`/app/principals/${p.id}`}
                            className="text-sm font-medium text-primary hover:underline"
                          >
                            {p.canonicalName}
                          </Link>
                          <div className="flex items-center gap-2 mt-0.5">
                            {p.state && (
                              <Badge
                                variant="secondary"
                                className="text-xs"
                              >
                                {p.state}
                              </Badge>
                            )}
                            <Badge variant="outline" className="text-xs">
                              {formatEnum(p.principalType)}
                            </Badge>
                          </div>
                        </div>
                        <div className="flex items-center gap-4 text-sm text-muted-foreground shrink-0">
                          <span>
                            {p.totalReports} report
                            {p.totalReports !== 1 ? "s" : ""}
                          </span>
                          {p.paidClaimCount > 0 && (
                            <Badge variant="destructive" className="text-xs">
                              {p.paidClaimCount} paid claim
                              {p.paidClaimCount !== 1 ? "s" : ""}
                            </Badge>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
