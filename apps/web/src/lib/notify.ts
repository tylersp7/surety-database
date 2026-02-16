/**
 * Reliable notification triggers via webhook outbox pattern.
 *
 * Instead of fire-and-forget HTTP calls, notifications are written to the
 * WebhookOutbox table and processed by a cron job with retry logic.
 * If n8n webhook URLs are not configured, notifications are silently skipped.
 */

import { prisma } from "./db";

type NotificationEvent =
  | "dispute_filed"
  | "report_approved"
  | "trial_expiring"
  | "stale_draft"
  | "virus_scan"
  | "suspicious_entity";

const WEBHOOK_ENV_MAP: Record<NotificationEvent, string> = {
  dispute_filed: "N8N_NOTIFY_DISPUTE_FILED_URL",
  report_approved: "N8N_NOTIFY_REPORT_APPROVED_URL",
  trial_expiring: "N8N_NOTIFY_TRIAL_EXPIRING_URL",
  stale_draft: "N8N_NOTIFY_STALE_DRAFT_URL",
  virus_scan: "N8N_VIRUS_SCAN_WEBHOOK_URL",
  suspicious_entity: "N8N_NOTIFY_SUSPICIOUS_ENTITY_URL",
};

/**
 * Queue a notification for delivery via the webhook outbox.
 * Non-blocking — failures are logged but never thrown.
 */
export function sendNotification(
  event: NotificationEvent,
  payload: Record<string, unknown>
) {
  const envKey = WEBHOOK_ENV_MAP[event];
  const webhookUrl = process.env[envKey];

  if (!webhookUrl) {
    // Not configured — silently skip
    return;
  }

  prisma.webhookOutbox
    .create({
      data: {
        eventType: event,
        payload: {
          event,
          ...payload,
          timestamp: new Date().toISOString(),
        },
        webhookUrl,
      },
    })
    .catch((err: unknown) => {
      console.error(`[notify:${event}] Failed to queue notification:`, err);
    });
}
