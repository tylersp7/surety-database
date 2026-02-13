"use client";

import { useEffect, useState } from "react";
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { apiFetch } from "@/lib/api-client";

interface Dispute {
  id: string;
  reportId: string;
  principalName: string;
  disputantName: string;
  disputantEmail: string;
  reason: string;
  status: string;
  resolutionNote: string | null;
  createdAt: string;
  updatedAt: string;
}

const statusColors: Record<string, "default" | "secondary" | "outline" | "destructive"> = {
  open: "destructive",
  under_review: "secondary",
  resolved: "default",
  rejected: "outline",
};

function formatStatus(status: string) {
  return status.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export default function DisputesInboxPage() {
  const [disputes, setDisputes] = useState<Dispute[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedDispute, setSelectedDispute] = useState<Dispute | null>(null);
  const [updateStatus, setUpdateStatus] = useState("");
  const [resolutionNote, setResolutionNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);

  async function fetchDisputes() {
    const { data } = await apiFetch<{ disputes: Dispute[]; total: number }>(
      "/disputes/inbox"
    );
    if (data?.disputes) setDisputes(data.disputes);
    setLoading(false);
  }

  useEffect(() => {
    fetchDisputes();
  }, []);

  async function handleUpdate() {
    if (!selectedDispute || !updateStatus) return;
    setSaving(true);
    const { error } = await apiFetch(`/disputes/${selectedDispute.id}`, {
      method: "PATCH",
      body: JSON.stringify({
        status: updateStatus,
        resolutionNote: resolutionNote || undefined,
      }),
    });
    if (!error) {
      setDisputes((prev) =>
        prev.map((d) =>
          d.id === selectedDispute.id
            ? { ...d, status: updateStatus, resolutionNote }
            : d
        )
      );
      setDialogOpen(false);
      setSelectedDispute(null);
      setUpdateStatus("");
      setResolutionNote("");
    }
    setSaving(false);
  }

  function openUpdateDialog(dispute: Dispute) {
    setSelectedDispute(dispute);
    setUpdateStatus(dispute.status);
    setResolutionNote(dispute.resolutionNote ?? "");
    setDialogOpen(true);
  }

  const openCount = disputes.filter(
    (d) => d.status === "open" || d.status === "under_review"
  ).length;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Disputes Inbox</h1>
        <p className="text-muted-foreground text-sm">
          Review and resolve disputes submitted by principals.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Total Disputes
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {loading ? "..." : disputes.length}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Open / Under Review
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {loading ? "..." : openCount}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Resolved
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {loading
                ? "..."
                : disputes.filter((d) => d.status === "resolved").length}
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">All Disputes</CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-sm text-muted-foreground">Loading...</p>
          ) : disputes.length === 0 ? (
            <p className="text-sm text-muted-foreground py-8 text-center">
              No disputes have been filed against your reports.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Disputant</TableHead>
                  <TableHead>Principal</TableHead>
                  <TableHead>Reason</TableHead>
                  <TableHead>Filed</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {disputes.map((d) => (
                  <TableRow key={d.id}>
                    <TableCell>
                      <div className="text-sm font-medium">
                        {d.disputantName}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {d.disputantEmail}
                      </div>
                    </TableCell>
                    <TableCell className="text-sm">
                      {d.principalName}
                    </TableCell>
                    <TableCell className="text-sm max-w-[300px] truncate">
                      {d.reason}
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {new Date(d.createdAt).toLocaleDateString()}
                    </TableCell>
                    <TableCell>
                      <Badge variant={statusColors[d.status] ?? "outline"}>
                        {formatStatus(d.status)}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => openUpdateDialog(d)}
                      >
                        {d.status === "resolved" || d.status === "rejected"
                          ? "View"
                          : "Review"}
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Update Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-[500px]">
          <DialogHeader>
            <DialogTitle>Dispute Details</DialogTitle>
            <DialogDescription>
              Review the dispute and update its status.
            </DialogDescription>
          </DialogHeader>
          {selectedDispute && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-4 text-sm">
                <div>
                  <span className="font-medium">Disputant:</span>{" "}
                  {selectedDispute.disputantName}
                </div>
                <div>
                  <span className="font-medium">Email:</span>{" "}
                  {selectedDispute.disputantEmail}
                </div>
              </div>
              <Separator />
              <div>
                <Label className="text-sm font-medium">Reason</Label>
                <p className="text-sm text-muted-foreground mt-1">
                  {selectedDispute.reason}
                </p>
              </div>
              <Separator />
              <div className="space-y-2">
                <Label htmlFor="status">Status</Label>
                <Select value={updateStatus} onValueChange={setUpdateStatus}>
                  <SelectTrigger id="status">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="open">Open</SelectItem>
                    <SelectItem value="under_review">Under Review</SelectItem>
                    <SelectItem value="resolved">Resolved</SelectItem>
                    <SelectItem value="rejected">Rejected</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="resolution">Resolution Note</Label>
                <Textarea
                  id="resolution"
                  placeholder="Describe the resolution or reason for rejection..."
                  value={resolutionNote}
                  onChange={(e) => setResolutionNote(e.target.value)}
                  rows={4}
                />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleUpdate} disabled={saving || !updateStatus}>
              {saving ? "Saving..." : "Update Dispute"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
