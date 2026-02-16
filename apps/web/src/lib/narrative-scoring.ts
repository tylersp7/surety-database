/**
 * LLM-based narrative quality scoring for surety bond reports.
 *
 * Uses the Anthropic Messages API (via native fetch, no SDK) to evaluate
 * the quality and completeness of a report's narrative summary. Designed
 * to be called fire-and-forget after report creation — never blocks the
 * API response.
 *
 * Graceful degradation:
 * - If ANTHROPIC_API_KEY is not set, returns score -1 (don't block).
 * - If the API call fails or times out, returns score -1 (don't block).
 * - If JSON parsing fails, returns a neutral score of 50.
 */

import { createLogger } from "./logger";

const log = createLogger("narrative-scoring");

const ANTHROPIC_API_URL = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_MODEL = "claude-haiku-4-5-20251001";
const ANTHROPIC_VERSION = "2023-06-01";
const MAX_TOKENS = 200;
const TIMEOUT_MS = 10_000;
const COMPLETENESS_THRESHOLD = 60;

export interface NarrativeContext {
  bondType: string;
  eventType: string;
  bondAmountCents?: number;
  claimPaidCents?: number;
}

export interface NarrativeScoreResult {
  /** 0-100 quality score, or -1 if scoring is unavailable */
  score: number;
  /** 1-2 sentence suggestion for improvement */
  feedback: string;
  /** true if score >= 60 (or if scoring is unavailable — don't block) */
  complete: boolean;
}

/**
 * Check whether narrative scoring is available.
 *
 * @returns true if the ANTHROPIC_API_KEY environment variable is set
 */
export function isNarrativeScoringEnabled(): boolean {
  return !!process.env.ANTHROPIC_API_KEY;
}

/**
 * Format cents as a dollar string, or return "Not specified" if absent.
 */
function formatCents(cents: number | undefined): string {
  if (cents == null) return "Not specified";
  return `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/**
 * Build the scoring prompt for the Anthropic API.
 */
function buildPrompt(narrative: string, context: NarrativeContext): string {
  const bondAmount = formatCents(context.bondAmountCents);
  const claimPaid = formatCents(context.claimPaidCents);

  return `You are a surety bond report quality assessor. Score the following narrative summary for a ${context.bondType} bond ${context.eventType} event.

Narrative: "${narrative}"

Context: Bond amount: ${bondAmount}, Claim paid: ${claimPaid}

Score from 0-100 based on:
- Factual specificity (dates, amounts, parties named): 0-30
- Completeness (timeline, cause, resolution/status): 0-30
- Clarity and actionability for other sureties: 0-20
- Professional tone (objective, not inflammatory): 0-20

Respond in exactly this JSON format, nothing else:
{"score": <number>, "feedback": "<1-2 sentence improvement suggestion>"}`;
}

/**
 * Score the quality and completeness of a report's narrative summary
 * using the Anthropic Messages API.
 *
 * This function is designed to be called fire-and-forget after report
 * creation. It never throws — all errors are caught and result in a
 * non-blocking fallback response.
 *
 * @param narrative - The narrative text to score
 * @param context - Bond type, event type, and optional monetary amounts
 * @returns A score result with numeric score, feedback, and completeness flag
 */
export async function scoreNarrative(
  narrative: string,
  context: NarrativeContext
): Promise<NarrativeScoreResult> {
  // If API key is not configured, don't block
  if (!isNarrativeScoringEnabled()) {
    return {
      score: -1,
      feedback: "Narrative scoring not configured",
      complete: true,
    };
  }

  const prompt = buildPrompt(narrative, context);

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);

    const response = await fetch(ANTHROPIC_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": process.env.ANTHROPIC_API_KEY!,
        "anthropic-version": ANTHROPIC_VERSION,
      },
      body: JSON.stringify({
        model: ANTHROPIC_MODEL,
        max_tokens: MAX_TOKENS,
        messages: [
          {
            role: "user",
            content: prompt,
          },
        ],
      }),
      signal: controller.signal,
    });

    clearTimeout(timeout);

    if (!response.ok) {
      log.error("Anthropic API returned non-OK status", {
        status: response.status,
        statusText: response.statusText,
      });
      return {
        score: -1,
        feedback: "Scoring temporarily unavailable",
        complete: true,
      };
    }

    const data = await response.json();

    // Extract text from the Messages API response
    const text: string | undefined = data?.content?.[0]?.text;
    if (!text) {
      log.warn("Anthropic API returned empty content", { data });
      return {
        score: 50,
        feedback: "Unable to assess narrative quality",
        complete: false,
      };
    }

    // Parse the JSON response from the model
    const parsed = JSON.parse(text) as { score: number; feedback: string };

    const score =
      typeof parsed.score === "number"
        ? Math.max(0, Math.min(100, Math.round(parsed.score)))
        : 50;

    const feedback =
      typeof parsed.feedback === "string" && parsed.feedback.length > 0
        ? parsed.feedback
        : "Unable to assess narrative quality";

    return {
      score,
      feedback,
      complete: score >= COMPLETENESS_THRESHOLD,
    };
  } catch (err: unknown) {
    if (err instanceof SyntaxError) {
      // JSON parse failure — return neutral score
      log.warn("Failed to parse scoring response JSON", { error: (err as Error).message });
      return {
        score: 50,
        feedback: "Unable to assess narrative quality",
        complete: false,
      };
    }

    // Network error, timeout, or other failure — don't block
    log.error("Narrative scoring failed", err);
    return {
      score: -1,
      feedback: "Scoring temporarily unavailable",
      complete: true,
    };
  }
}
