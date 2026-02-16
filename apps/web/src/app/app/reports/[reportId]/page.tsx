"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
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
import { Shield, Clock, AlertTriangle, CheckCircle } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { formatCents } from "@surety/shared";

function narrativeScoreBadge(score: number | null) {
  if (score == null || score < 0) return null;
  const variant: "default" | "secondary" | "destructive" =
    score >= 80 ? "default" : score >= 60 ? "secondary" : "destructive";
  const label = score >= 80 ? "High Quality" : score >= 60 ? "Acceptable" : "Needs Improvement";
  return (
    <Badge variant={variant} className="text-xs">
      {label} ({score}/100)
    </Badge>
  );
}

function scanStatusIcon(status: string | null) {
  switch (status) {
    case "clean":
      return <CheckCircle className="h-3.5 w-3.5 text-green-600" />;
    case "quarantined":
      return <AlertTriangle className="h-3.5 w-3.5 text-red-600" />;
    case "pending":
      return <Clock className="h-3.5 w-3.5 text-yellow-600" />;
    default:
      return null;
  }
}

interface ReportDetail {
  id: string;
  principalId: string;
  principalName: string;
  principalType: string;
  bondType: string;
  eventType: string;
  jurisdictionState: string;
  eventDate: string;
  bondAmountCents: string | null;
  claimPaidCents: string | null;
  outstandingBalanceCents: string | null;
  narrativeSummary: string | null;
  narrativeScore: number | null;
  narrativeFeedback: string | null;
  bondNumber: string | null;
  internalClaimId: string | null;
  status: string;
  submittedByName: string | null;
  approvedByName: string | null;
  publishedAt: string | null;
  retractedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface EvidenceFile {
  id: string;
  filename: string;
  mimeType: string | null;
  scanStatus: string | null;
  uploadedAt: string;
}

interface ReportVersion {
  id: string;
  versionNum: number;
  changeSummary: string | null;
  changedByName: string | null;
  createdAt: string;
}

const statusColors: Record<string, "default" | "secondary" | "outline" | "destructive"> = {
  draft: "outline",
  pending_approval: "secondary",
  published: "default",
  amended: "default",
  retracted: "destructive",
};

function formatEnum(val: string) {
  return val.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export default function ReportDetailPage() {
  const { reportId } = useParams<{ reportId: string }>();
  const router = useRouter();
  const [report, setReport] = useState<ReportDetail | null>(null);
  const [evidence, setEvidence] = useState<EvidenceFile[]>([]);
  const [versions, setVersions] = useState<ReportVersion[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);

  useEffect(() => {
    Promise.all([
      apiFetch<ReportDetail & { evidence?: EvidenceFile[] }>(`/reports/${reportId}`),
      apiFetch<{ versions: ReportVersion[] }>(`/reports/${reportId}/versions`),
    ])
      .then(([reportRes, versionsRes]) => {
        if (reportRes.data) {
          const { evidence: ev, ...rest } = reportRes.data;
          setReport(rest);
          if (ev) setEvidence(ev);
        }
        if (versionsRes.data?.versions) {
          setVersions(versionsRes.data.versions);
        }
      })
      .catch((err) => {
        console.error("[report detail] Failed to load:", err);
      })
      .finally(() => {
        setLoading(false);
      });
  }, [reportId]);

  async function handleAction(action: "submit" | "approve" | "retract") {
    setActionLoading(true);
    const { error } = await apiFetch(
      `/reports/${reportId}/${action}`,
      { method: "POST" }
    );
    if (!error) {
      // Re-fetch full report to get updated state
      const { data } = await apiFetch<ReportDetail>(`/reports/${reportId}`);
      if (data) setReport(data);
    }
    setActionLoading(false);
  }

  async function handleDownloadEvidence(evidenceId: string) {
    const { data } = await apiFetch<{ downloadUrl: string }>(
      `/reports/${reportId}/evidence/${evidenceId}/download-url`
    );
    if (data?.downloadUrl) {
      window.open(data.downloadUrl, "_blank");
    }
  }

  if (loading) {
    return <p className="text-muted-foreground">Loading...</p>;
  }

  if (!report) {
    return <p className="text-muted-foreground">Report not found.</p>;
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between">
        <div>
          <div className="flex items-center gap-3 mb-1">
            <h1 className="text-2xl font-bold tracking-tight">
              Report Details
            </h1>
            <Badge variant={statusColors[report.status] ?? "outline"}>
              {formatEnum(report.status)}
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            Created {new Date(report.createdAt).toLocaleDateString()}
            {report.publishedAt &&
              ` · Published ${new Date(report.publishedAt).toLocaleDateString()}`}
          </p>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-2">
          {report.status === "draft" && (
            <>
              <Button
                variant="outline"
                onClick={() =>
                  router.push(`/app/reports/${reportId}/edit`)
                }
              >
                Edit
              </Button>
              <Button
                onClick={() => handleAction("submit")}
                disabled={actionLoading}
              >
                {actionLoading ? "..." : "Submit for Approval"}
              </Button>
            </>
          )}
          {report.status === "pending_approval" && (
            <>
              <Button
                onClick={() => handleAction("approve")}
                disabled={actionLoading}
              >
                {actionLoading ? "..." : "Approve"}
              </Button>
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button variant="destructive" disabled={actionLoading}>
                    Reject
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Reject this report?</AlertDialogTitle>
                    <AlertDialogDescription>
                      This will retract the report and return it to draft
                      state.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction
                      onClick={() => handleAction("retract")}
                    >
                      Confirm
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </>
          )}
          {(report.status === "published" || report.status === "amended") && (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="destructive" disabled={actionLoading}>
                  Retract Report
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Retract this report?</AlertDialogTitle>
                  <AlertDialogDescription>
                    This will remove the report from public visibility. This
                    action is recorded in the audit log.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction
                    onClick={() => handleAction("retract")}
                  >
                    Confirm Retraction
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Main Details */}
        <div className="lg:col-span-2 space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">Principal</CardTitle>
            </CardHeader>
            <CardContent>
              <button
                className="text-sm font-semibold hover:underline"
                onClick={() =>
                  router.push(`/app/principals/${report.principalId}`)
                }
              >
                {report.principalName}
              </button>
              <span className="text-sm text-muted-foreground ml-2">
                ({formatEnum(report.principalType)})
              </span>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-sm">Event Details</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 gap-4 text-sm">
                <div>
                  <span className="font-medium">Bond Type</span>
                  <p className="text-muted-foreground">
                    {formatEnum(report.bondType)}
                  </p>
                </div>
                <div>
                  <span className="font-medium">Event Type</span>
                  <p className="text-muted-foreground">
                    {formatEnum(report.eventType)}
                  </p>
                </div>
                <div>
                  <span className="font-medium">Jurisdiction</span>
                  <p className="text-muted-foreground">
                    {report.jurisdictionState}
                  </p>
                </div>
                <div>
                  <span className="font-medium">Event Date</span>
                  <p className="text-muted-foreground">{report.eventDate}</p>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-sm">Financial</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-3 gap-4 text-sm">
                <div>
                  <span className="font-medium">Bond Amount</span>
                  <p className="text-muted-foreground">
                    {report.bondAmountCents
                      ? formatCents(BigInt(report.bondAmountCents))
                      : "—"}
                  </p>
                </div>
                <div>
                  <span className="font-medium">Claim Paid</span>
                  <p className="text-muted-foreground">
                    {report.claimPaidCents
                      ? formatCents(BigInt(report.claimPaidCents))
                      : "—"}
                  </p>
                </div>
                <div>
                  <span className="font-medium">Outstanding Balance</span>
                  <p className="text-muted-foreground">
                    {report.outstandingBalanceCents
                      ? formatCents(BigInt(report.outstandingBalanceCents))
                      : "—"}
                  </p>
                </div>
              </div>
              {(report.bondNumber || report.internalClaimId) && (
                <>
                  <Separator className="my-4" />
                  <div className="grid grid-cols-2 gap-4 text-sm">
                    {report.bondNumber && (
                      <div>
                        <span className="font-medium">Bond Number</span>
                        <p className="text-muted-foreground">
                          {report.bondNumber}
                        </p>
                      </div>
                    )}
                    {report.internalClaimId && (
                      <div>
                        <span className="font-medium">Internal Claim ID</span>
                        <p className="text-muted-foreground">
                          {report.internalClaimId}
                        </p>
                      </div>
                    )}
                  </div>
                </>
              )}
            </CardContent>
          </Card>

          {report.narrativeSummary && (
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardTitle className="text-sm">Narrative Summary</CardTitle>
                  {narrativeScoreBadge(report.narrativeScore)}
                </div>
              </CardHeader>
              <CardContent>
                <p className="text-sm whitespace-pre-wrap">
                  {report.narrativeSummary}
                </p>
                {report.narrativeFeedback &&
                  report.narrativeScore !== null &&
                  report.narrativeScore < 60 && (
                    <div className="mt-3 rounded-md bg-muted p-3 text-xs text-muted-foreground">
                      <span className="font-medium">Suggestion: </span>
                      {report.narrativeFeedback}
                    </div>
                  )}
              </CardContent>
            </Card>
          )}
        </div>

        {/* Sidebar */}
        <div className="space-y-4">
          {/* Evidence */}
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">
                Evidence ({evidence.length})
              </CardTitle>
            </CardHeader>
            <CardContent>
              {evidence.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No evidence attached.
                </p>
              ) : (
                <div className="space-y-2">
                  {evidence.map((file) => (
                    <div
                      key={file.id}
                      className="flex items-center justify-between text-sm"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        {scanStatusIcon(file.scanStatus)}
                        <span className="truncate max-w-[130px]">
                          {file.filename}
                        </span>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={file.scanStatus === "quarantined"}
                        onClick={() => handleDownloadEvidence(file.id)}
                      >
                        {file.scanStatus === "quarantined" ? "Blocked" : "Download"}
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Workflow Info */}
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">Workflow</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              {report.submittedByName && (
                <div>
                  <span className="font-medium">Submitted by:</span>{" "}
                  <span className="text-muted-foreground">
                    {report.submittedByName}
                  </span>
                </div>
              )}
              {report.approvedByName && (
                <div>
                  <span className="font-medium">Approved by:</span>{" "}
                  <span className="text-muted-foreground">
                    {report.approvedByName}
                  </span>
                </div>
              )}
              {report.retractedAt && (
                <div>
                  <span className="font-medium">Retracted:</span>{" "}
                  <span className="text-muted-foreground">
                    {new Date(report.retractedAt).toLocaleDateString()}
                  </span>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Version History */}
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">
                Version History ({versions.length})
              </CardTitle>
            </CardHeader>
            <CardContent>
              {versions.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No version history.
                </p>
              ) : (
                <div className="space-y-3">
                  {versions.map((v) => (
                    <div key={v.id} className="text-sm">
                      <div className="flex items-center justify-between">
                        <span className="font-medium">v{v.versionNum}</span>
                        <span className="text-xs text-muted-foreground">
                          {new Date(v.createdAt).toLocaleDateString()}
                        </span>
                      </div>
                      {v.changeSummary && (
                        <p className="text-muted-foreground text-xs mt-0.5">
                          {v.changeSummary}
                        </p>
                      )}
                      {v.changedByName && (
                        <p className="text-muted-foreground text-xs">
                          by {v.changedByName}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
