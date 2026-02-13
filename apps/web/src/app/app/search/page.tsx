"use client";

import { Suspense, useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { ThumbsUp, ThumbsDown } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api-client";
import type { PrincipalSearchResult } from "@surety/shared";

const US_STATES = [
  "AL","AK","AZ","AR","CA","CO","CT","DE","FL","GA","HI","ID","IL","IN","IA",
  "KS","KY","LA","ME","MD","MA","MI","MN","MS","MO","MT","NE","NV","NH","NJ",
  "NM","NY","NC","ND","OH","OK","OR","PA","RI","SC","SD","TN","TX","UT","VT",
  "VA","WA","WV","WI","WY","DC",
];

function confidenceColor(score: number): "default" | "secondary" | "outline" | "destructive" {
  if (score >= 0.9) return "default";
  if (score >= 0.7) return "secondary";
  return "outline";
}

function confidenceLabel(score: number): string {
  if (score >= 0.9) return "High";
  if (score >= 0.7) return "Medium";
  return "Low";
}

export default function SearchPage() {
  return (
    <Suspense>
      <SearchContent />
    </Suspense>
  );
}

function SearchContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [query, setQuery] = useState(searchParams.get("q") ?? "");
  const [state, setState] = useState("");
  const [licenseNumber, setLicenseNumber] = useState("");
  const [results, setResults] = useState<PrincipalSearchResult[]>([]);
  const [searched, setSearched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [feedbackGiven, setFeedbackGiven] = useState<Set<string>>(new Set());

  async function handleFeedback(
    e: React.MouseEvent,
    result: PrincipalSearchResult,
    confirmed: boolean,
  ) {
    e.stopPropagation();

    const { error } = await apiFetch("/search/principals/feedback", {
      method: "POST",
      body: JSON.stringify({
        principalId: result.principalId,
        searchQuery: query,
        matchTier: result.matchTier,
        matchScore: result.matchConfidence,
        confirmed,
      }),
    });

    if (error) {
      toast.error("Failed to submit feedback: " + error.message);
      return;
    }

    setFeedbackGiven((prev) => new Set(prev).add(result.principalId));
    toast.success(
      confirmed ? "Match confirmed" : "Match rejected",
    );
  }

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    if (!query.trim()) return;

    setLoading(true);
    setSearched(true);

    const { data, error } = await apiFetch<{
      results: PrincipalSearchResult[];
      total: number;
    }>("/search/principals", {
      method: "POST",
      body: JSON.stringify({
        query: query.trim(),
        state: state || undefined,
        licenseNumber: licenseNumber || undefined,
      }),
    });

    if (data) {
      setResults(data.results);
    } else {
      // In dev without API connected, show empty state
      console.error("Search error:", error);
      setResults([]);
    }

    setLoading(false);
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Search Principals</h1>
        <p className="text-muted-foreground text-sm">
          Find contractors and businesses by name, state, or license number.
        </p>
      </div>

      {/* Search Form */}
      <Card>
        <CardContent className="pt-6">
          <form onSubmit={handleSearch} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="md:col-span-2 space-y-2">
                <Label htmlFor="query">Principal Name</Label>
                <Input
                  id="query"
                  placeholder='e.g. "Acme Construction LLC"'
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="state">State</Label>
                <Select value={state} onValueChange={setState}>
                  <SelectTrigger id="state">
                    <SelectValue placeholder="Any state" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="any">Any state</SelectItem>
                    {US_STATES.map((s) => (
                      <SelectItem key={s} value={s}>
                        {s}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="space-y-2">
                <Label htmlFor="license">License Number (optional)</Label>
                <Input
                  id="license"
                  placeholder="e.g. CL-123456"
                  value={licenseNumber}
                  onChange={(e) => setLicenseNumber(e.target.value)}
                />
              </div>
              <div className="flex items-end">
                <Button type="submit" disabled={loading || !query.trim()}>
                  {loading ? "Searching..." : "Search"}
                </Button>
              </div>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Results */}
      {searched && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold">
              {results.length} result{results.length !== 1 ? "s" : ""}
            </h2>
            {results.length > 0 && (
              <p className="text-xs text-muted-foreground">
                Confirm license number when available
              </p>
            )}
          </div>

          {results.length === 0 ? (
            <Card>
              <CardContent className="py-12 text-center">
                <p className="text-muted-foreground">
                  No principals found matching your search criteria.
                </p>
              </CardContent>
            </Card>
          ) : (
            results.map((result) => (
              <Card
                key={result.principalId}
                className="cursor-pointer hover:bg-muted/50 transition"
                onClick={() =>
                  router.push(`/app/principals/${result.principalId}`)
                }
              >
                <CardContent className="py-4">
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        <span className="font-semibold truncate">
                          {result.canonicalName}
                        </span>
                        {result.state && (
                          <Badge variant="outline" className="shrink-0">
                            {result.state}
                          </Badge>
                        )}
                      </div>
                      <div className="flex items-center gap-4 text-sm text-muted-foreground">
                        <span>{result.summary.totalReports} report(s)</span>
                        {result.summary.paidClaimCount > 0 && (
                          <span>
                            {result.summary.paidClaimCount} paid claim(s)
                          </span>
                        )}
                        {result.summary.defaultCount > 0 && (
                          <span>
                            {result.summary.defaultCount} default(s)
                          </span>
                        )}
                        {result.summary.mostRecentEventDate && (
                          <span>
                            Last event: {result.summary.mostRecentEventDate}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Badge variant="outline" className="text-xs">
                        {result.matchTier}
                      </Badge>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        disabled={feedbackGiven.has(result.principalId)}
                        onClick={(e) => handleFeedback(e, result, true)}
                        aria-label="Confirm match"
                      >
                        <ThumbsUp className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        disabled={feedbackGiven.has(result.principalId)}
                        onClick={(e) => handleFeedback(e, result, false)}
                        aria-label="Reject match"
                      >
                        <ThumbsDown className="h-4 w-4" />
                      </Button>
                      <Badge variant={confidenceColor(result.matchConfidence)}>
                        {confidenceLabel(result.matchConfidence)}{" "}
                        ({Math.round(result.matchConfidence * 100)}%)
                      </Badge>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))
          )}
        </div>
      )}
    </div>
  );
}
