"use client";

import { useState } from "react";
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

// TODO: Replace with real API calls once connected to Supabase
const mockStats = {
  totalReports: 42,
  pendingApprovals: 3,
  openDisputes: 1,
  searchesThisMonth: 156,
};

const mockRecentReports = [
  {
    id: "1",
    principal: "Acme Construction LLC",
    bondType: "contract_performance",
    eventType: "paid_claim",
    status: "published",
    eventDate: "2025-01-15",
  },
  {
    id: "2",
    principal: "Pinnacle Builders Inc",
    bondType: "contract_payment",
    eventType: "formal_default_takeover",
    status: "pending_approval",
    eventDate: "2025-01-22",
  },
  {
    id: "3",
    principal: "Riverside Plumbing Co",
    bondType: "commercial_license_permit",
    eventType: "cancellation_for_cause",
    status: "draft",
    eventDate: "2025-02-01",
  },
];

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

  function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    if (searchQuery.trim()) {
      router.push(`/app/search?q=${encodeURIComponent(searchQuery.trim())}`);
    }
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
        <StatCard title="Total Reports" value={mockStats.totalReports} />
        <StatCard
          title="Pending Approvals"
          value={mockStats.pendingApprovals}
          href="/app/approvals"
        />
        <StatCard
          title="Open Disputes"
          value={mockStats.openDisputes}
          href="/app/disputes"
        />
        <StatCard title="Searches (30d)" value={mockStats.searchesThisMonth} />
      </div>

      {/* Recent Reports */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recent Reports</CardTitle>
        </CardHeader>
        <CardContent>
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
              {mockRecentReports.map((report) => (
                <TableRow
                  key={report.id}
                  className="cursor-pointer"
                  onClick={() => router.push(`/app/reports/${report.id}`)}
                >
                  <TableCell className="font-medium">
                    {report.principal}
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
                        (statusColors[report.status] as "default" | "secondary" | "destructive" | "outline") ??
                        "outline"
                      }
                    >
                      {report.status.replace(/_/g, " ")}
                    </Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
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
