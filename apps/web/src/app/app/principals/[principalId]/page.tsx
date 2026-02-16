"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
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
import { Separator } from "@/components/ui/separator";
import { apiFetch } from "@/lib/api-client";
import { formatCents } from "@surety/shared";

interface PrincipalDetail {
  id: string;
  canonicalName: string;
  principalType: string;
  state: string | null;
  identifiers: { id: string; idType: string; idValue: string; idState: string | null }[];
  aliases: { id: string; alias: string }[];
  reports: {
    id: string;
    bondType: string;
    eventType: string;
    jurisdictionState: string;
    eventDate: string;
    bondAmountCents: string | null;
    claimPaidCents: string | null;
    status: string;
    publishedAt: string | null;
  }[];
  linkedEntities: {
    id: string;
    canonicalName: string;
    state: string | null;
    createdAt: string;
  }[];
}

function formatEnum(val: string) {
  return val.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export default function PrincipalDetailPage() {
  const { principalId } = useParams<{ principalId: string }>();
  const [principal, setPrincipal] = useState<PrincipalDetail | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<PrincipalDetail>(`/principals/${principalId}`).then(({ data }) => {
      if (data) setPrincipal(data);
      setLoading(false);
    });
  }, [principalId]);

  if (loading) {
    return <p className="text-muted-foreground">Loading...</p>;
  }

  if (!principal) {
    return <p className="text-muted-foreground">Principal not found.</p>;
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold tracking-tight">
          {principal.canonicalName}
        </h1>
        <div className="flex items-center gap-2 mt-1">
          <Badge variant="outline">{formatEnum(principal.principalType)}</Badge>
          {principal.state && (
            <Badge variant="secondary">{principal.state}</Badge>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Identifiers & Aliases */}
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">Identifiers</CardTitle>
            </CardHeader>
            <CardContent>
              {principal.identifiers.length === 0 ? (
                <p className="text-sm text-muted-foreground">None on file</p>
              ) : (
                <div className="space-y-2">
                  {principal.identifiers.map((id) => (
                    <div key={id.id} className="text-sm">
                      <span className="font-medium">{formatEnum(id.idType)}</span>
                      <span className="text-muted-foreground ml-2">
                        {id.idValue}
                        {id.idState && ` (${id.idState})`}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-sm">Known Aliases</CardTitle>
            </CardHeader>
            <CardContent>
              {principal.aliases.length === 0 ? (
                <p className="text-sm text-muted-foreground">None on file</p>
              ) : (
                <div className="space-y-1">
                  {principal.aliases.map((a) => (
                    <p key={a.id} className="text-sm">
                      {a.alias}
                    </p>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {principal.linkedEntities && principal.linkedEntities.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">
                  Related Entities (Same FEIN)
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-2">
                  {principal.linkedEntities.map((entity) => (
                    <div
                      key={entity.id}
                      className="flex items-center justify-between"
                    >
                      <Link
                        href={`/app/principals/${entity.id}`}
                        className="text-sm font-medium text-primary hover:underline"
                      >
                        {entity.canonicalName}
                      </Link>
                      {entity.state && (
                        <Badge variant="secondary" className="text-xs">
                          {entity.state}
                        </Badge>
                      )}
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}
        </div>

        {/* Report Timeline */}
        <div className="lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">
                Report History ({principal.reports.length})
              </CardTitle>
            </CardHeader>
            <CardContent>
              {principal.reports.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No published reports for this principal.
                </p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>Event</TableHead>
                      <TableHead>Bond Type</TableHead>
                      <TableHead>State</TableHead>
                      <TableHead className="text-right">Bond Amount</TableHead>
                      <TableHead className="text-right">Claim Paid</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {principal.reports.map((r) => (
                      <TableRow key={r.id}>
                        <TableCell className="text-sm">
                          {r.eventDate}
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
                        <TableCell className="text-sm text-right">
                          {r.claimPaidCents
                            ? formatCents(BigInt(r.claimPaidCents))
                            : "—"}
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline" className="text-xs">
                            {r.status}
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
      </div>
    </div>
  );
}
