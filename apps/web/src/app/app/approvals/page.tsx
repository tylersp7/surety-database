"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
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
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { apiFetch } from "@/lib/api-client";
import { formatCents } from "@surety/shared";

interface PendingReport {
  id: string;
  principalName: string;
  bondType: string;
  eventType: string;
  jurisdictionState: string;
  eventDate: string;
  bondAmountCents: string | null;
  submittedAt: string;
  submittedByName: string;
}

function formatEnum(val: string) {
  return val.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export default function ApprovalsPage() {
  const router = useRouter();
  const [reports, setReports] = useState<PendingReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState<string | null>(null);

  async function fetchPending() {
    const { data } = await apiFetch<{ reports: PendingReport[] }>(
      "/reports?status=pending_approval"
    );
    if (data?.reports) setReports(data.reports);
    setLoading(false);
  }

  useEffect(() => {
    fetchPending();
  }, []);

  async function handleApprove(reportId: string) {
    setActionLoading(reportId);
    const { error } = await apiFetch(`/reports/${reportId}/approve`, {
      method: "POST",
    });
    if (!error) {
      setReports((prev) => prev.filter((r) => r.id !== reportId));
    }
    setActionLoading(null);
  }

  async function handleRetract(reportId: string) {
    setActionLoading(reportId);
    const { error } = await apiFetch(`/reports/${reportId}/retract`, {
      method: "POST",
      body: JSON.stringify({ reason: "Rejected during approval review" }),
    });
    if (!error) {
      setReports((prev) => prev.filter((r) => r.id !== reportId));
    }
    setActionLoading(null);
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">
          Pending Approvals
        </h1>
        <p className="text-muted-foreground text-sm">
          Review and approve submitted reports before they are published.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            Awaiting Review ({loading ? "..." : reports.length})
          </CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-sm text-muted-foreground">Loading...</p>
          ) : reports.length === 0 ? (
            <p className="text-sm text-muted-foreground py-8 text-center">
              No reports pending approval.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Principal</TableHead>
                  <TableHead>Event</TableHead>
                  <TableHead>Bond Type</TableHead>
                  <TableHead>State</TableHead>
                  <TableHead className="text-right">Bond Amount</TableHead>
                  <TableHead>Submitted</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {reports.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="font-medium">
                      {r.principalName}
                    </TableCell>
                    <TableCell className="text-sm">
                      {formatEnum(r.eventType)}
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {formatEnum(r.bondType)}
                    </TableCell>
                    <TableCell className="text-sm">
                      {r.jurisdictionState}
                    </TableCell>
                    <TableCell className="text-sm text-right">
                      {r.bondAmountCents
                        ? formatCents(BigInt(r.bondAmountCents))
                        : "—"}
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {new Date(r.submittedAt).toLocaleDateString()}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            router.push(`/app/reports/${r.id}`)
                          }
                        >
                          View
                        </Button>
                        <Button
                          size="sm"
                          onClick={() => handleApprove(r.id)}
                          disabled={actionLoading === r.id}
                        >
                          {actionLoading === r.id ? "..." : "Approve"}
                        </Button>
                        <AlertDialog>
                          <AlertDialogTrigger asChild>
                            <Button
                              size="sm"
                              variant="destructive"
                              disabled={actionLoading === r.id}
                            >
                              Reject
                            </Button>
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>
                                Reject this report?
                              </AlertDialogTitle>
                              <AlertDialogDescription>
                                This will retract the report and notify the
                                submitter. The report can be edited and
                                resubmitted.
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>Cancel</AlertDialogCancel>
                              <AlertDialogAction
                                onClick={() => handleRetract(r.id)}
                              >
                                Confirm Rejection
                              </AlertDialogAction>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>
                      </div>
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
