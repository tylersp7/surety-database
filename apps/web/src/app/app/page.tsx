"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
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

type ReportSummary = {
  id: string;
  bondType: string;
  eventType: string;
  eventDate: string;
  status: string;
  principal: { canonicalName: string; state: string | null };
};

type ReportsResponse = {
  reports: ReportSummary[];
  total: number;
  counts: Record<string, number>;
};

const statusColors: Record<string, string> = {
  draft: "outline",
  pending_approval: "secondary",
  published: "default",
  amended: "default",
  retracted: "destructive",
};

function formatBondType(type: string) {
  return type.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatEventType(type: string) {
  return type.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export default function DashboardPage() {
  const router = useRouter();
  const [searchQuery, setSearchQuery] = useState("");

  const [loading, setLoading] = useState(true);
  const [reports, setReports] = useState<ReportSummary[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [totalReports, setTotalReports] = useState(0);
  const [openDisputes, setOpenDisputes] = useState(0);

  useEffect(() => {
    async function loadDashboard() {
      // Fetch recent reports + counts
      const reportsRes = await apiFetch<ReportsResponse>(
        "/reports?pageSize=5"
      );

      if (reportsRes.error) {
        if (reportsRes.error.code === "UNAUTHORIZED") {
          router.replace("/app/onboarding");
          return;
        }
        // Non-fatal — show empty state
        setLoading(false);
        return;
      }

      if (reportsRes.data) {
        setReports(reportsRes.data.reports);
        setCounts(reportsRes.data.counts);
        setTotalReports(reportsRes.data.total);
      }

      // Fetch open disputes count (may 403 if not verified — that's OK)
      const disputesRes = await apiFetch<{
        data: unknown[];
        pagination: { total: number };
      }>("/disputes/inbox?pageSize=1");

      if (disputesRes.data) {
        setOpenDisputes(disputesRes.data.pagination.total);
      }

      setLoading(false);
    }

    loadDashboard();
  }, [router]);

  function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    if (searchQuery.trim()) {
      router.push(`/app/search?q=${encodeURIComponent(searchQuery.trim())}`);
    }
  }

  if (loading) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Dashboard</h1>
          <p className="text-muted-foreground text-sm">Loading...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Dashboard</h1>
        <p className="text-muted-foreground text-sm">
          Overview of your organization&apos;s activity.
        </p>
      </div>

      {/* Quick Search */}
      <Card>
        <CardContent className="pt-6">
          <form onSubmit={handleSearch} className="flex gap-3">
            <Input
              placeholder="Search principals by name, state, or license number..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="flex-1"
            />
            <Button type="submit">Search</Button>
          </form>
        </CardContent>
      </Card>

      {/* Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard title="Total Reports" value={totalReports} />
        <StatCard
          title="Pending Approvals"
          value={counts.pending_approval ?? 0}
          href="/app/approvals"
        />
        <StatCard
          title="Open Disputes"
          value={openDisputes}
          href="/app/disputes"
        />
        <StatCard
          title="Published"
          value={counts.published ?? 0}
        />
      </div>

      {/* Recent Reports */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recent Reports</CardTitle>
        </CardHeader>
        <CardContent>
          {reports.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              <p className="text-sm">No reports yet.</p>
              <Button
                variant="outline"
                className="mt-3"
                onClick={() => router.push("/app/reports/new")}
              >
                Create Your First Report
              </Button>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Principal</TableHead>
                  <TableHead>Bond Type</TableHead>
                  <TableHead>Event</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {reports.map((report) => (
                  <TableRow
                    key={report.id}
                    className="cursor-pointer"
                    onClick={() => router.push(`/app/reports/${report.id}`)}
                  >
                    <TableCell className="font-medium">
                      {report.principal.canonicalName}
                      {report.principal.state && (
                        <span className="text-muted-foreground ml-1">
                          ({report.principal.state})
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {formatBondType(report.bondType)}
                    </TableCell>
                    <TableCell className="text-sm">
                      {formatEventType(report.eventType)}
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {report.eventDate}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          (statusColors[report.status] as
                            | "default"
                            | "secondary"
                            | "destructive"
                            | "outline") ?? "outline"
                        }
                      >
                        {report.status.replace(/_/g, " ")}
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function StatCard({
  title,
  value,
  href,
}: {
  title: string;
  value: number;
  href?: string;
}) {
  const router = useRouter();
  return (
    <Card
      className={href ? "cursor-pointer hover:bg-muted/50 transition" : ""}
      onClick={href ? () => router.push(href) : undefined}
    >
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="text-2xl font-bold">{value}</div>
      </CardContent>
    </Card>
  );
}
