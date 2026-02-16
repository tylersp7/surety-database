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
import { ThumbsUp, ThumbsDown, ChevronDown, ChevronUp, Lightbulb } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api-client";
import type { PrincipalSearchResult } from "@surety/shared";

const US_STATES = [
  "AL","AK","AZ","AR","CA","CO","CT","DE","FL","GA","HI","ID","IL","IN","IA",
  "KS","KY","LA","ME","MD","MA","MI","MN","MS","MO","MT","NE","NV","NH","NJ",
  "NM","NY","NC","ND","OH","OK","OR","PA","RI","SC","SD","TN","TX","UT","VT",
  "VA","WA","WV","WI","WY","DC",
];

const SIGNAL_LABELS: Record<string, { label: string; variant: "default" | "secondary" | "outline" }> = {
  ssn: { label: "SSN Match", variant: "default" },
  ssn_associate: { label: "SSN (Associate)", variant: "default" },
  license: { label: "License", variant: "default" },
  fein: { label: "FEIN", variant: "default" },
  phone: { label: "Phone", variant: "secondary" },
  name_exact: { label: "Exact Name", variant: "secondary" },
  name_fuzzy: { label: "Fuzzy Name", variant: "outline" },
  alias: { label: "Alias", variant: "outline" },
  spouse: { label: "Spouse", variant: "outline" },
  associate: { label: "Associate", variant: "outline" },
  network_associate: { label: "Network", variant: "outline" },
  address: { label: "Address", variant: "outline" },
};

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
  const [ssnLastFour, setSsnLastFour] = useState("");
  const [fein, setFein] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showTips, setShowTips] = useState(false);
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
        ssnLastFour: ssnLastFour || undefined,
        fein: fein || undefined,
        phoneNumber: phoneNumber || undefined,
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
          Search for contractors and businesses by name, identifiers, or known associates.
        </p>
      </div>

      {/* Evasion Tips Panel */}
      <Card className="border-dashed">
        <button
          type="button"
          onClick={() => setShowTips(!showTips)}
          className="w-full px-6 py-3 flex items-center justify-between text-left"
        >
          <div className="flex items-center gap-2">
            <Lightbulb className="h-4 w-4 text-amber-500" />
            <span className="text-sm font-medium">Search Tips: Catching Evasion</span>
          </div>
          {showTips ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>
        {showTips && (
          <CardContent className="pt-0 pb-4">
            <ul className="space-y-2 text-sm text-muted-foreground">
              <li className="flex gap-2">
                <span className="text-amber-500 shrink-0">•</span>
                <span><strong>Search without a state filter</strong> — principals often relocate after a default to get a fresh license</span>
              </li>
              <li className="flex gap-2">
                <span className="text-amber-500 shrink-0">•</span>
                <span><strong>Try name variations</strong> — abbreviations, initials, maiden names (e.g., "J Smith" vs "John Smith")</span>
              </li>
              <li className="flex gap-2">
                <span className="text-amber-500 shrink-0">•</span>
                <span><strong>Always include SSN or FEIN when available</strong> — these catch name changes and re-incorporations with near-certainty</span>
              </li>
              <li className="flex gap-2">
                <span className="text-amber-500 shrink-0">•</span>
                <span><strong>Review Medium and Low confidence matches</strong> — contractors who change names often surface at 60-70% confidence</span>
              </li>
              <li className="flex gap-2">
                <span className="text-amber-500 shrink-0">•</span>
                <span><strong>Check associate connections</strong> — click through to principal details and look for shared owners, officers, or spouses across entities</span>
              </li>
            </ul>
          </CardContent>
        )}
      </Card>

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

            {/* Advanced Search Toggle */}
            <button
              type="button"
              onClick={() => setShowAdvanced(!showAdvanced)}
              className="text-sm text-muted-foreground hover:text-foreground flex items-center gap-1"
            >
              {showAdvanced ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              Advanced Search
            </button>

            {/* Advanced Search Fields */}
            {showAdvanced && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="ssnLastFour">SSN Last 4 (optional)</Label>
                  <Input
                    id="ssnLastFour"
                    placeholder="1234"
                    value={ssnLastFour}
                    onChange={(e) => setSsnLastFour(e.target.value)}
                    maxLength={4}
                  />
                  <p className="text-xs text-muted-foreground mt-1">Deterministic match — catches name changes and re-incorporations</p>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="fein">Federal EIN (optional)</Label>
                  <Input
                    id="fein"
                    placeholder="XX-XXXXXXX"
                    value={fein}
                    onChange={(e) => setFein(e.target.value)}
                  />
                  <p className="text-xs text-muted-foreground mt-1">Matches across business entities</p>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="phoneNumber">Phone Number (optional)</Label>
                  <Input
                    id="phoneNumber"
                    placeholder="(555) 123-4567"
                    value={phoneNumber}
                    onChange={(e) => setPhoneNumber(e.target.value)}
                  />
                  <p className="text-xs text-muted-foreground mt-1">Often stays the same across entity changes</p>
                </div>
              </div>
            )}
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
              <CardContent className="py-8 space-y-4">
                <p className="text-center font-medium">No principals found</p>
                <div className="max-w-md mx-auto space-y-2 text-sm text-muted-foreground">
                  <p className="font-medium text-foreground">This doesn't mean no risk. Try:</p>
                  <ul className="space-y-1.5">
                    <li className="flex gap-2">
                      <span>1.</span>
                      <span><strong>Remove the state filter</strong> — the principal may have relocated after a previous default</span>
                    </li>
                    <li className="flex gap-2">
                      <span>2.</span>
                      <span><strong>Try shorter name fragments</strong> — search "Smith" instead of "Smith Construction LLC"</span>
                    </li>
                    <li className="flex gap-2">
                      <span>3.</span>
                      <span><strong>Use SSN or FEIN in Advanced Search</strong> — these identifiers catch name changes and re-incorporations</span>
                    </li>
                    <li className="flex gap-2">
                      <span>4.</span>
                      <span><strong>Try alternate spellings or initials</strong> — "J Smith" instead of "John Smith"</span>
                    </li>
                  </ul>
                  <p className="text-xs mt-3 pt-3 border-t">
                    No results may simply mean this principal hasn't been reported yet by any surety in the network.
                  </p>
                </div>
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
                      {result.matchSignals && result.matchSignals.length > 0 && (
                        <div className="flex items-center gap-1 mt-1 flex-wrap">
                          <span className="text-xs text-muted-foreground mr-1">Matched:</span>
                          {result.matchSignals.map((signal) => {
                            const info = SIGNAL_LABELS[signal];
                            return info ? (
                              <Badge key={signal} variant={info.variant} className="text-[10px] px-1.5 py-0">
                                {info.label}
                              </Badge>
                            ) : null;
                          })}
                        </div>
                      )}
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
