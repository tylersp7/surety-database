import { prisma } from "@/lib/db";
import { sendNotification } from "@/lib/notify";
import { withCronLogging } from "@/lib/cron";

/**
 * Configurable scan window: how many days back to look for newly created principals.
 */
const TEMPORAL_SCAN_DAYS = 7;

/**
 * Maximum notifications to send per cron run to avoid flooding.
 */
const MAX_NOTIFICATIONS_PER_RUN = 20;

/**
 * Minimum suspicion score to trigger a notification.
 */
const SCORE_THRESHOLD = 30;

/**
 * Temporal proximity window: reports published within this many days
 * before the new principal was created are considered suspicious.
 */
const TEMPORAL_WINDOW_DAYS = 90;

// ─── Types ──────────────────────────────────────────────

interface CandidateRow {
  new_principal_id: string;
  new_name: string;
  new_created_at: Date;
  new_state: string | null;
  new_fein: string | null;
  old_principal_id: string;
  old_name: string;
  old_state: string | null;
  old_fein: string | null;
  name_sim: number;
  event_type: string;
  published_at: Date;
}

interface SharedAssociateRow {
  new_principal_id: string;
  old_principal_id: string;
  shared_count: bigint;
}

interface SuspiciousMatch {
  newPrincipalId: string;
  newPrincipalName: string;
  newCreatedAt: string;
  oldPrincipalId: string;
  oldPrincipalName: string;
  score: number;
  reasons: string[];
}

// ─── Scoring ────────────────────────────────────────────

function scorePair(
  candidate: CandidateRow,
  sharedAssociateCount: number
): { score: number; reasons: string[] } {
  let score = 0;
  const reasons: string[] = [];

  // Name similarity: 0-40 points (linear scale from sim 0.4 to 1.0)
  const nameSim = Number(candidate.name_sim);
  if (nameSim > 0.4) {
    const namePoints = Math.round(((nameSim - 0.4) / 0.6) * 40);
    score += namePoints;
    reasons.push(
      `Name similarity: ${(nameSim * 100).toFixed(0)}% (+${namePoints})`
    );
  }

  // Shared associates: +20 each, max 40
  if (sharedAssociateCount > 0) {
    const assocPoints = Math.min(sharedAssociateCount * 20, 40);
    score += assocPoints;
    reasons.push(`Shared associates: ${sharedAssociateCount} (+${assocPoints})`);
  }

  // Same FEIN: +30
  if (
    candidate.new_fein &&
    candidate.old_fein &&
    candidate.new_fein === candidate.old_fein
  ) {
    score += 30;
    reasons.push("Same FEIN (+30)");
  }

  // Same state: +10
  if (
    candidate.new_state &&
    candidate.old_state &&
    candidate.new_state === candidate.old_state
  ) {
    score += 10;
    reasons.push(`Same state: ${candidate.new_state} (+10)`);
  }

  // Temporal proximity bonus: closer in time = more suspicious
  const publishedAt = new Date(candidate.published_at);
  const createdAt = new Date(candidate.new_created_at);
  const daysDiff = Math.abs(
    (createdAt.getTime() - publishedAt.getTime()) / (1000 * 60 * 60 * 24)
  );
  if (daysDiff <= TEMPORAL_WINDOW_DAYS) {
    const proximityPoints = Math.round(
      Math.max(0, 10 * (1 - daysDiff / TEMPORAL_WINDOW_DAYS))
    );
    if (proximityPoints > 0) {
      score += proximityPoints;
      reasons.push(
        `Temporal proximity: ${Math.round(daysDiff)} days apart (+${proximityPoints})`
      );
    }
  }

  return { score, reasons };
}

// ─── Route Handler ──────────────────────────────────────

/**
 * GET /api/v1/cron/suspicious-entities — Detect temporal clustering patterns.
 *
 * Identifies newly created principals that appear suspiciously similar to
 * older principals with published adverse reports.
 */
export const GET = withCronLogging("suspicious-entities", async (_req, log) => {
  log.info("Starting suspicious entity scan", {
    scanDays: TEMPORAL_SCAN_DAYS,
    scoreThreshold: SCORE_THRESHOLD,
  });

  const scanCutoff = new Date(
    Date.now() - TEMPORAL_SCAN_DAYS * 24 * 60 * 60 * 1000
  );

  // Step 1: Find candidate pairs
  const candidates = await prisma.$queryRaw<CandidateRow[]>`
    SELECT
      new_p.id AS new_principal_id,
      new_p.canonical_name AS new_name,
      new_p.created_at AS new_created_at,
      new_p.state AS new_state,
      new_p.fein AS new_fein,
      old_p.id AS old_principal_id,
      old_p.canonical_name AS old_name,
      old_p.state AS old_state,
      old_p.fein AS old_fein,
      similarity(new_p.name_normalized, old_p.name_normalized) AS name_sim,
      r.event_type,
      r.published_at
    FROM principals new_p
    JOIN principals old_p ON new_p.id != old_p.id
      AND new_p.created_at > old_p.created_at
      AND (
        similarity(new_p.name_normalized, old_p.name_normalized) > 0.4
        OR (new_p.fein IS NOT NULL AND new_p.fein = old_p.fein)
        OR new_p.state = old_p.state
      )
    JOIN reports r ON r.principal_id = old_p.id
      AND r.status IN ('published', 'amended')
      AND r.published_at > new_p.created_at - make_interval(days => ${TEMPORAL_WINDOW_DAYS})
    WHERE new_p.created_at > ${scanCutoff}
    ORDER BY name_sim DESC
    LIMIT 100
  `;

  if (candidates.length === 0) {
    return { scanned: 0, suspicious: 0, notified: 0 };
  }

  const scannedPrincipalIds = new Set(
    candidates.map((c) => c.new_principal_id)
  );

  // Step 2: Batch-check shared associates
  const pairKeys = candidates.map(
    (c) => `${c.new_principal_id}:${c.old_principal_id}`
  );
  const uniquePairs = [...new Set(pairKeys)];

  const newIds = [...new Set(candidates.map((c) => c.new_principal_id))];
  const oldIds = [...new Set(candidates.map((c) => c.old_principal_id))];

  const sharedAssociates = await prisma.$queryRaw<SharedAssociateRow[]>`
    SELECT
      a1.principal_id AS new_principal_id,
      a2.principal_id AS old_principal_id,
      COUNT(*) AS shared_count
    FROM principal_associates a1
    JOIN principal_associates a2
      ON a1.name_normalized = a2.name_normalized
      AND a1.principal_id != a2.principal_id
    WHERE a1.principal_id = ANY(${newIds}::uuid[])
      AND a2.principal_id = ANY(${oldIds}::uuid[])
    GROUP BY a1.principal_id, a2.principal_id
  `;

  const sharedMap = new Map<string, number>();
  for (const row of sharedAssociates) {
    const key = `${row.new_principal_id}:${row.old_principal_id}`;
    sharedMap.set(key, Number(row.shared_count));
  }

  // Step 3: Score each candidate pair
  const bestMatches = new Map<string, SuspiciousMatch>();

  for (const candidate of candidates) {
    const pairKey = `${candidate.new_principal_id}:${candidate.old_principal_id}`;
    const sharedCount = sharedMap.get(pairKey) ?? 0;
    const { score, reasons } = scorePair(candidate, sharedCount);

    if (score < SCORE_THRESHOLD) continue;

    const existing = bestMatches.get(pairKey);
    if (!existing || score > existing.score) {
      bestMatches.set(pairKey, {
        newPrincipalId: candidate.new_principal_id,
        newPrincipalName: candidate.new_name,
        newCreatedAt: new Date(candidate.new_created_at).toISOString(),
        oldPrincipalId: candidate.old_principal_id,
        oldPrincipalName: candidate.old_name,
        score,
        reasons,
      });
    }
  }

  const suspiciousMatches = [...bestMatches.values()].sort(
    (a, b) => b.score - a.score
  );

  log.info("Scoring complete", {
    candidatePairs: uniquePairs.length,
    suspiciousCount: suspiciousMatches.length,
  });

  // Step 4: Send notifications (capped per run)
  let notified = 0;

  if (suspiciousMatches.length > 0) {
    const toNotify = suspiciousMatches.slice(0, MAX_NOTIFICATIONS_PER_RUN);

    for (const match of toNotify) {
      sendNotification("suspicious_entity", {
        newPrincipalId: match.newPrincipalId,
        newPrincipalName: match.newPrincipalName,
        newCreatedAt: match.newCreatedAt,
        oldPrincipalId: match.oldPrincipalId,
        oldPrincipalName: match.oldPrincipalName,
        score: match.score,
        reasons: match.reasons,
      });
      notified++;
    }
  }

  return {
    scanned: scannedPrincipalIds.size,
    suspicious: suspiciousMatches.length,
    notified,
  };
});
