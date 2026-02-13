"use client";

import { useEffect, useState, useCallback } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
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

type DuplicateResult = {
  newPrincipal: {
    id: string;
    name: string;
    state: string | null;
    createdAt: string;
  };
  existingPrincipal: {
    id: string;
    name: string;
    state: string | null;
  };
  similarity: number;
};

type DuplicateResponse = {
  duplicates: DuplicateResult[];
  total: number;
};

export default function DuplicatesPage() {
  const [threshold, setThreshold] = useState(0.7);
  const [daysBack, setDaysBack] = useState(30);
  const [limit, setLimit] = useState(20);

  const [loading, setLoading] = useState(true);
  const [duplicates, setDuplicates] = useState<DuplicateResult[]>([]);
  const [total, setTotal] = useState(0);
  const [merging, setMerging] = useState<string | null>(null);
  const [mergeDialog, setMergeDialog] = useState<DuplicateResult | null>(null);

  const fetchDuplicates = useCallback(async () => {
    setLoading(true);
    const { data } = await apiFetch<DuplicateResponse>(
      `/admin/principals/duplicates?threshold=${threshold}&daysBack=${daysBack}&limit=${limit}`
    );
    if (data) {
      setDuplicates(data.duplicates);
      setTotal(data.total);
    }
    setLoading(false);
  }, [threshold, daysBack, limit]);

  useEffect(() => {
    fetchDuplicates();
  }, [fetchDuplicates]);

  async function executeMerge(dup: DuplicateResult) {
    const pairKey = `${dup.newPrincipal.id}-${dup.existingPrincipal.id}`;
    setMerging(pairKey);

    const { error } = await apiFetch("/admin/principals/merge", {
      method: "POST",
      body: JSON.stringify({
        keepId: dup.existingPrincipal.id,
        mergeId: dup.newPrincipal.id,
      }),
    });

    if (error) {
      toast.error(`Merge failed: ${error.message}`);
    } else {
      toast.success(
        `Merged "${dup.newPrincipal.name}" into "${dup.existingPrincipal.name}".`
      );
      setDuplicates((prev) =>
        prev.filter(
          (d) =>
            !(
              d.newPrincipal.id === dup.newPrincipal.id &&
              d.existingPrincipal.id === dup.existingPrincipal.id
            )
        )
      );
      setTotal((prev) => prev - 1);
    }

    setMerging(null);
  }

  function similarityColor(score: number): "default" | "secondary" | "destructive" {
    if (score >= 0.9) return "destructive";
    if (score >= 0.8) return "default";
    return "secondary";
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">
          Duplicate Principals
        </h1>
        <p className="text-muted-foreground text-sm">
          Identify and merge duplicate principal records by name similarity.
        </p>
      </div>

      {/* Filters */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Filters</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-2">
              <Label htmlFor="threshold">
                Similarity Threshold: {(threshold * 100).toFixed(0)}%
              </Label>
              <input
                id="threshold"
                type="range"
                min={0.5}
                max={1.0}
                step={0.05}
                value={threshold}
                onChange={(e) => setThreshold(parseFloat(e.target.value))}
                className="w-full accent-primary"
              />
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>50%</span>
                <span>100%</span>
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="daysBack">Days Back</Label>
              <Input
                id="daysBack"
                type="number"
                min={1}
                max={365}
                value={daysBack}
                onChange={(e) =>
                  setDaysBack(Math.max(1, parseInt(e.target.value) || 1))
                }
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="limit">Max Results</Label>
              <Input
                id="limit"
                type="number"
                min={1}
                max={100}
                value={limit}
                onChange={(e) =>
                  setLimit(Math.max(1, parseInt(e.target.value) || 1))
                }
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Results Summary */}
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          {loading
            ? "Searching..."
            : `Found ${total} potential duplicate${total !== 1 ? "s" : ""}`}
        </p>
        <Button variant="outline" size="sm" onClick={fetchDuplicates}>
          Refresh
        </Button>
      </div>

      {/* Duplicate Cards */}
      {loading ? (
        <p className="text-sm text-muted-foreground">Loading...</p>
      ) : duplicates.length === 0 ? (
        <Card>
          <CardContent className="py-8 text-center">
            <p className="text-sm text-muted-foreground">
              No duplicates found with the current filters.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {duplicates.map((dup) => {
            const pairKey = `${dup.newPrincipal.id}-${dup.existingPrincipal.id}`;
            return (
              <Card key={pairKey}>
                <CardContent className="pt-6">
                  <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] gap-4 items-center">
                    {/* New Principal (left) */}
                    <div className="space-y-1">
                      <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                        New Principal
                      </p>
                      <p className="font-semibold">{dup.newPrincipal.name}</p>
                      <p className="text-sm text-muted-foreground">
                        {dup.newPrincipal.state ?? "No state"}
                        {" -- "}
                        Created{" "}
                        {new Date(
                          dup.newPrincipal.createdAt
                        ).toLocaleDateString()}
                      </p>
                    </div>

                    {/* Similarity Badge (center) */}
                    <div className="flex flex-col items-center gap-1">
                      <Badge variant={similarityColor(dup.similarity)}>
                        {(dup.similarity * 100).toFixed(0)}% match
                      </Badge>
                      <span className="text-xs text-muted-foreground">
                        similarity
                      </span>
                    </div>

                    {/* Existing Principal (right) */}
                    <div className="space-y-1 md:text-right">
                      <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                        Existing Principal
                      </p>
                      <p className="font-semibold">
                        {dup.existingPrincipal.name}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        {dup.existingPrincipal.state ?? "No state"}
                      </p>
                    </div>
                  </div>

                  <Separator className="my-4" />

                  <div className="flex items-center justify-between">
                    <p className="text-xs text-muted-foreground">
                      Merge will keep{" "}
                      <span className="font-medium text-foreground">
                        {dup.existingPrincipal.name}
                      </span>{" "}
                      and reassign reports from{" "}
                      <span className="font-medium text-foreground">
                        {dup.newPrincipal.name}
                      </span>
                    </p>
                    <Button
                      size="sm"
                      onClick={() => setMergeDialog(dup)}
                      disabled={merging === pairKey}
                    >
                      {merging === pairKey ? "Merging..." : "Merge"}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <AlertDialog
        open={!!mergeDialog}
        onOpenChange={(open) => !open && setMergeDialog(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Merge Principals</AlertDialogTitle>
            <AlertDialogDescription>
              {mergeDialog && (
                <>
                  Merge &ldquo;{mergeDialog.newPrincipal.name}&rdquo; into
                  &ldquo;{mergeDialog.existingPrincipal.name}&rdquo;?
                  <br />
                  <br />
                  All reports, aliases, and identifiers from the merged
                  principal will be reassigned. This action cannot be undone.
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (mergeDialog) {
                  executeMerge(mergeDialog);
                  setMergeDialog(null);
                }
              }}
            >
              Merge
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
