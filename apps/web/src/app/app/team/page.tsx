"use client";

import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { apiFetch } from "@/lib/api-client";
import { toast } from "sonner";

interface OrgUser {
  id: string;
  email: string;
  fullName: string | null;
  role: string;
  isActive: boolean;
}

const roleLabels: Record<string, string> = {
  org_admin: "Admin",
  reporter: "Reporter",
  underwriter: "Underwriter",
  compliance: "Compliance",
  api_client: "API Client",
};

export default function TeamPage() {
  const [users, setUsers] = useState<OrgUser[]>([]);
  const [loading, setLoading] = useState(true);

  // Invite dialog
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("reporter");
  const [inviting, setInviting] = useState(false);

  useEffect(() => {
    apiFetch<{ data: OrgUser[]; pagination: unknown }>("/orgs/me/users").then(
      ({ data }) => {
        if (data) setUsers(data.data);
        setLoading(false);
      }
    );
  }, []);

  async function handleInvite() {
    if (!inviteEmail.trim()) return;
    setInviting(true);
    const { data, error } = await apiFetch<{
      userId: string;
      email: string;
      role: string;
      status: string;
    }>("/orgs/me/users", {
      method: "POST",
      body: JSON.stringify({
        email: inviteEmail.trim(),
        role: inviteRole,
      }),
    });
    if (data) {
      setUsers((prev) => [
        ...prev,
        {
          id: data.userId,
          email: data.email,
          fullName: null,
          role: data.role,
          isActive: false,
        },
      ]);
      setInviteOpen(false);
      setInviteEmail("");
      setInviteRole("reporter");
      toast.success(`Invitation sent to ${data.email}`);
    } else {
      toast.error(error?.message ?? "Failed to send invitation");
    }
    setInviting(false);
  }

  async function handleRoleChange(userId: string, newRole: string) {
    const { error } = await apiFetch(`/orgs/me/users/${userId}`, {
      method: "PATCH",
      body: JSON.stringify({ role: newRole }),
    });
    if (!error) {
      setUsers((prev) =>
        prev.map((u) => (u.id === userId ? { ...u, role: newRole } : u))
      );
      toast.success("Role updated");
    } else {
      toast.error(error?.message ?? "Failed to update role");
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">
          Team &amp; Surety Agents
        </h1>
        <p className="text-muted-foreground text-sm">
          Manage your organization&apos;s team members and surety agents.
        </p>
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle className="text-base">
              Members ({loading ? "..." : users.length})
            </CardTitle>
            <Button size="sm" onClick={() => setInviteOpen(true)}>
              Invite Member
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-sm text-muted-foreground">Loading...</p>
          ) : users.length === 0 ? (
            <p className="text-sm text-muted-foreground py-8 text-center">
              No team members or agents yet. Invite your first member.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {users.map((user) => (
                  <TableRow key={user.id}>
                    <TableCell className="font-medium">
                      {user.fullName || "—"}
                    </TableCell>
                    <TableCell className="text-sm">{user.email}</TableCell>
                    <TableCell>
                      <Select
                        value={user.role}
                        onValueChange={(val) =>
                          handleRoleChange(user.id, val)
                        }
                      >
                        <SelectTrigger className="w-[140px]">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {Object.entries(roleLabels).map(
                            ([value, label]) => (
                              <SelectItem key={value} value={value}>
                                {label}
                              </SelectItem>
                            )
                          )}
                        </SelectContent>
                      </Select>
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={user.isActive ? "default" : "outline"}
                      >
                        {user.isActive ? "Active" : "Invited"}
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Invite Dialog */}
      <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Invite Team Member or Agent</DialogTitle>
            <DialogDescription>
              Send an invitation to join your organization. They&apos;ll
              receive an email to set up their account.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="inviteEmail">Email Address</Label>
              <Input
                id="inviteEmail"
                type="email"
                placeholder="colleague@example.com"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="inviteRole">Role</Label>
              <Select value={inviteRole} onValueChange={setInviteRole}>
                <SelectTrigger id="inviteRole">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(roleLabels).map(([value, label]) => (
                    <SelectItem key={value} value={value}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setInviteOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={handleInvite}
              disabled={inviting || !inviteEmail.trim()}
            >
              {inviting ? "Sending..." : "Send Invite"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
