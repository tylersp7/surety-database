"use client";

import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { apiFetch } from "@/lib/api-client";

interface TierStats {
  total: number;
  confirmed: number;
  rejected: number;
  confirmRate: number;
}

interface RejectedQuery {
  searchQuery: string;
  rejections: number;
  total: number;
}

interface VolumeEntry {
  date: string;
  total: number;
  confirmed: number;
  rejected: number;
}

interface AnalyticsResponse {
  byTier: Record<string, TierStats>;
  topRejectedQueries: RejectedQuery[];
  volumeOverTime: VolumeEntry[];
  summary: {
    totalFeedback: number;
    overallConfirmRate: number;
  };
}

function confirmRateColor(rate: number): string {
  const pct = rate * 100;
  if (pct >= 80) return "text-green-600";
  if (pct >= 50) return "text-yellow-600";
  return "text-red-600";
}

export default function SearchAnalyticsPage() {
  const [loading, setLoading] = useState(true);
  const [analytics, setAnalytics] = useState<AnalyticsResponse | null>(null);

  useEffect(() => {
    apiFetch<AnalyticsResponse>("/admin/search-analytics").then(({ data }) => {
      if (data) setAnalytics(data);
      setLoading(false);
    });
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">
          Search Analytics
        </h1>
        <p className="text-muted-foreground text-sm">
          Match feedback data to improve search quality.
        </p>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Total Feedback
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {loading ? "..." : (analytics?.summary.totalFeedback ?? 0)}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Overall Confirm Rate
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {loading
                ? "..."
                : `${((analytics?.summary.overallConfirmRate ?? 0) * 100).toFixed(1)}%`}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Confirmation by Tier */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Confirmation by Tier</CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-sm text-muted-foreground">Loading...</p>
          ) : !analytics || Object.keys(analytics.byTier).length === 0 ? (
            <p className="text-sm text-muted-foreground py-8 text-center">
              No match feedback data available yet.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Tier</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead className="text-right">Confirmed</TableHead>
                  <TableHead className="text-right">Rejected</TableHead>
                  <TableHead className="text-right">Confirm Rate</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {Object.entries(analytics.byTier).map(([tier, stats]) => (
                  <TableRow key={tier}>
                    <TableCell>
                      <Badge variant="outline">{tier}</Badge>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {stats.total}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {stats.confirmed}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {stats.rejected}
                    </TableCell>
                    <TableCell
                      className={`text-right tabular-nums font-medium ${confirmRateColor(stats.confirmRate)}`}
                    >
                      {(stats.confirmRate * 100).toFixed(1)}%
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Top Rejected Queries */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Top Rejected Queries</CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-sm text-muted-foreground">Loading...</p>
          ) : !analytics || analytics.topRejectedQueries.length === 0 ? (
            <p className="text-sm text-muted-foreground py-8 text-center">
              No match feedback data available yet.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Search Query</TableHead>
                  <TableHead className="text-right">Rejections</TableHead>
                  <TableHead className="text-right">Total Feedback</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {analytics.topRejectedQueries.slice(0, 10).map((q, i) => (
                  <TableRow key={i}>
                    <TableCell className="font-medium">
                      {q.searchQuery}
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-red-600">
                      {q.rejections}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {q.total}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Volume Over Time */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Volume Over Time</CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-sm text-muted-foreground">Loading...</p>
          ) : !analytics || analytics.volumeOverTime.length === 0 ? (
            <p className="text-sm text-muted-foreground py-8 text-center">
              No match feedback data available yet.
            </p>
          ) : (
            <VolumeChart entries={analytics.volumeOverTime.slice(-30)} />
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function VolumeChart({ entries }: { entries: VolumeEntry[] }) {
  const maxTotal = Math.max(...entries.map((e) => e.total), 1);

  return (
    <div className="space-y-2">
      {entries.map((entry) => {
        const confirmedPct = (entry.confirmed / maxTotal) * 100;
        const rejectedPct = (entry.rejected / maxTotal) * 100;
        const dateLabel = new Date(entry.date).toLocaleDateString("en-US", {
          month: "short",
          day: "numeric",
        });

        return (
          <div key={entry.date}>
            <div className="flex items-center justify-between mb-1">
              <span className="text-xs font-medium w-16 shrink-0">
                {dateLabel}
              </span>
              <span className="text-xs text-muted-foreground tabular-nums">
                {entry.total}
              </span>
            </div>
            <div className="h-5 w-full rounded bg-muted overflow-hidden flex">
              {entry.confirmed > 0 && (
                <div
                  className="h-full bg-green-500 transition-all duration-500"
                  style={{ width: `${confirmedPct}%` }}
                />
              )}
              {entry.rejected > 0 && (
                <div
                  className="h-full bg-red-500 transition-all duration-500"
                  style={{ width: `${rejectedPct}%` }}
                />
              )}
            </div>
          </div>
        );
      })}

      {/* Legend */}
      <div className="flex items-center gap-4 pt-2">
        <div className="flex items-center gap-1.5">
          <div className="h-3 w-3 rounded bg-green-500" />
          <span className="text-xs text-muted-foreground">Confirmed</span>
        </div>
        <div className="flex items-center gap-1.5">
          <div className="h-3 w-3 rounded bg-red-500" />
          <span className="text-xs text-muted-foreground">Rejected</span>
        </div>
      </div>
    </div>
  );
}
