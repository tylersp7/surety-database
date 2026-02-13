"use client";

import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { apiFetch } from "@/lib/api-client";
import { toast } from "sonner";

type PendingOrg = {
  id: string;
  legalName: string;
  dbaName?: string;
  orgType: string;
  state?: string;
  naicCode?: string;
  npn?: string;
  verificationNotes?: string;
  createdAt: string;
};

function formatOrgType(type: string) {
  return type.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export default function VerificationsPage() {
  const [loading, setLoading] = useState(true);
  const [orgs, setOrgs] = useState<PendingOrg[]>([]);
  const [total, setTotal] = useState(0);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<{
    orgId: string;
    action: "approve" | "reject";
    orgName: string;
  } | null>(null);

  useEffect(() => {
    async function fetchPending() {
      const { data } = await apiFetch<{ orgs: PendingOrg[]; total: number }>(
        "/admin/orgs/pending"
      );
      if (data) {
        setOrgs(data.orgs);
        setTotal(data.total);
      }
      setLoading(false);
    }

    fetchPending();
  }, []);

  async function executeAction(orgId: string, action: "approve" | "reject") {
    const orgName =
      orgs.find((o) => o.id === orgId)?.legalName ?? "this organization";

    setActionLoading(orgId);

    const { error } = await apiFetch(`/admin/orgs/${orgId}/verify`, {
      method: "PATCH",
      body: JSON.stringify({ action }),
    });

    if (error) {
      toast.error(`Failed to ${action}: ${error.message}`);
    } else {
      toast.success(
        action === "approve"
          ? `${orgName} has been approved.`
          : `${orgName} has been rejected.`
      );
      setOrgs((prev) => prev.filter((o) => o.id !== orgId));
      setTotal((prev) => prev - 1);
    }

    setActionLoading(null);
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">
          Org Verifications
        </h1>
        <p className="text-muted-foreground text-sm">
          Review and approve pending organization verification requests.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            Pending Requests ({loading ? "..." : total})
          </CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-sm text-muted-foreground">Loading...</p>
          ) : orgs.length === 0 ? (
            <p className="text-sm text-muted-foreground py-8 text-center">
              No pending verification requests.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Legal Name</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>State</TableHead>
                  <TableHead>NAIC / NPN</TableHead>
                  <TableHead>Created</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {orgs.map((org) => (
                  <TableRow key={org.id}>
                    <TableCell>
                      <div className="font-medium">{org.legalName}</div>
                      {org.dbaName && (
                        <div className="text-xs text-muted-foreground">
                          DBA: {org.dbaName}
                        </div>
                      )}
                      {org.verificationNotes && (
                        <div className="text-xs text-muted-foreground mt-0.5 max-w-[250px] truncate">
                          Note: {org.verificationNotes}
                        </div>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline">
                        {formatOrgType(org.orgType)}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-sm">
                      {org.state ?? "---"}
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {org.naicCode || org.npn ? (
                        <span>
                          {org.naicCode && <>NAIC: {org.naicCode}</>}
                          {org.naicCode && org.npn && <br />}
                          {org.npn && <>NPN: {org.npn}</>}
                        </span>
                      ) : (
                        "---"
                      )}
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {new Date(org.createdAt).toLocaleDateString()}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-2">
                        <Button
                          size="sm"
                          onClick={() =>
                            setConfirmDialog({
                              orgId: org.id,
                              action: "approve",
                              orgName: org.legalName,
                            })
                          }
                          disabled={actionLoading === org.id}
                          className="bg-green-600 hover:bg-green-700 text-white"
                        >
                          {actionLoading === org.id ? "..." : "Approve"}
                        </Button>
                        <Button
                          size="sm"
                          variant="destructive"
                          onClick={() =>
                            setConfirmDialog({
                              orgId: org.id,
                              action: "reject",
                              orgName: org.legalName,
                            })
                          }
                          disabled={actionLoading === org.id}
                        >
                          {actionLoading === org.id ? "..." : "Reject"}
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <AlertDialog
        open={!!confirmDialog}
        onOpenChange={(open) => !open && setConfirmDialog(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmDialog?.action === "approve"
                ? "Approve Organization"
                : "Reject Organization"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirmDialog?.action === "approve"
                ? `Approve "${confirmDialog.orgName}"? This will grant them verified access to the platform.`
                : `Reject "${confirmDialog?.orgName}"? This will deny their verification request.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant={
                confirmDialog?.action === "reject" ? "destructive" : "default"
              }
              onClick={() => {
                if (confirmDialog) {
                  executeAction(confirmDialog.orgId, confirmDialog.action);
                  setConfirmDialog(null);
                }
              }}
            >
              {confirmDialog?.action === "approve" ? "Approve" : "Reject"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
