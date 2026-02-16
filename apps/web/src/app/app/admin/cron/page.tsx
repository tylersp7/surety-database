"use client";

import { useEffect, useState, useCallback } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { apiFetch } from "@/lib/api-client";

// ─── Types ──────────────────────────────────────────────

interface CronLogEntry {
  id: string;
  jobName: string;
  startedAt: string;
  durationMs: number;
  status: string;
  result: Record<string, unknown> | null;
  errorMessage: string | null;
}

interface JobSummary {
  jobName: string;
  totalRuns: number;
  successCount: number;
  errorCount: number;
  avgDurationMs: number;
  lastRun: string;
}

interface CronLogsResponse {
  entries: CronLogEntry[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  jobSummaries: JobSummary[];
}

// ─── Constants ─────────────────────────────────────────

const ALL_JOBS = [
  "process-outbox",
  "trial-expiring",
  "stale-drafts",
  "refresh-views",
  "cleanup-evidence",
  "suspicious-entities",
  "retention-policy",
];

// ─── Helpers ────────────────────────────────────────────

function statusVariant(
  status: string
): "default" | "destructive" {
  return status === "success" ? "default" : "destructive";
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
  });
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function formatResult(result: Record<string, unknown> | null): string {
  if (!result) return "--";
  const parts = Object.entries(result)
    .filter(([, v]) => typeof v === "number" || typeof v === "boolean")
    .map(([k, v]) => `${k}: ${v}`);
  return parts.length > 0 ? parts.join(", ") : "--";
}

// ─── Component ──────────────────────────────────────────

export default function CronJobsPage() {
  const [jobFilter, setJobFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<CronLogsResponse | null>(null);

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams({
      page: String(page),
      pageSize: "25",
    });
    if (jobFilter !== "all") params.set("jobName", jobFilter);
    if (statusFilter !== "all") params.set("status", statusFilter);

    const { data: result } = await apiFetch<CronLogsResponse>(
      `/admin/cron-logs?${params.toString()}`
    );
    if (result) setData(result);
    setLoading(false);
  }, [jobFilter, statusFilter, page]);

  useEffect(() => {
    fetchLogs();
  }, [fetchLogs]);

  useEffect(() => {
    setPage(1);
  }, [jobFilter, statusFilter]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Cron Job Health</h1>
        <p className="text-muted-foreground text-sm">
          Monitor cron job execution history, success rates, and performance.
        </p>
      </div>

      {/* Summary Cards */}
      {data?.jobSummaries && data.jobSummaries.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {data.jobSummaries.map((s) => (
            <Card key={s.jobName}>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">
                  {s.jobName}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">
                    {s.totalRuns} runs (24h)
                  </span>
                  <Badge
                    variant={s.errorCount > 0 ? "destructive" : "default"}
                  >
                    {s.errorCount > 0
                      ? `${s.errorCount} errors`
                      : "All passing"}
                  </Badge>
                </div>
                <div className="mt-1 text-xs text-muted-foreground">
                  Avg: {formatDuration(s.avgDurationMs)} | Last:{" "}
                  {formatDate(s.lastRun)}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Filters */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Filters</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="text-sm font-medium">Job</label>
              <Select value={jobFilter} onValueChange={setJobFilter}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Jobs</SelectItem>
                  {ALL_JOBS.map((job) => (
                    <SelectItem key={job} value={job}>
                      {job}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">Status</label>
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All</SelectItem>
                  <SelectItem value="success">Success</SelectItem>
                  <SelectItem value="error">Error</SelectItem>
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
            ? "Loading..."
            : `${data?.total ?? 0} execution${data?.total === 1 ? "" : "s"} total`}
        </p>
        <Button variant="outline" size="sm" onClick={fetchLogs}>
          Refresh
        </Button>
      </div>

      {/* Table */}
      <Card>
        <CardContent className="p-0">
          {loading ? (
            <p className="text-sm text-muted-foreground p-6 text-center">
              Loading...
            </p>
          ) : !data || data.entries.length === 0 ? (
            <p className="text-sm text-muted-foreground py-8 text-center">
              No cron execution logs found.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Job</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Duration</TableHead>
                  <TableHead>Result</TableHead>
                  <TableHead>Started</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.entries.map((entry) => (
                  <TableRow key={entry.id}>
                    <TableCell className="font-medium">
                      {entry.jobName}
                    </TableCell>
                    <TableCell>
                      <Badge variant={statusVariant(entry.status)}>
                        {entry.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="tabular-nums">
                      {formatDuration(entry.durationMs)}
                    </TableCell>
                    <TableCell
                      className="max-w-[250px] text-xs text-muted-foreground truncate"
                      title={
                        entry.errorMessage ??
                        (entry.result
                          ? JSON.stringify(entry.result)
                          : undefined)
                      }
                    >
                      {entry.status === "error"
                        ? entry.errorMessage ?? "Unknown error"
                        : formatResult(entry.result)}
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground whitespace-nowrap">
                      {formatDate(entry.startedAt)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Pagination */}
      {data && data.totalPages > 1 && (
        <div className="flex items-center justify-between">
          <p className="text-sm text-muted-foreground">
            Page {data.page} of {data.totalPages}
          </p>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Previous
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= data.totalPages}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
