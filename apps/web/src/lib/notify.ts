/**
 * Fire-and-forget notification triggers via n8n webhooks.
 *
 * Each event type has a corresponding env var for the n8n webhook URL.
 * If not configured, the notification is silently skipped.
 */

type NotificationEvent =
  | "dispute_filed"
  | "report_approved"
  | "trial_expiring"
  | "stale_draft";

const WEBHOOK_ENV_MAP: Record<NotificationEvent, string> = {
  dispute_filed: "N8N_NOTIFY_DISPUTE_FILED_URL",
  report_approved: "N8N_NOTIFY_REPORT_APPROVED_URL",
  trial_expiring: "N8N_NOTIFY_TRIAL_EXPIRING_URL",
  stale_draft: "N8N_NOTIFY_STALE_DRAFT_URL",
};

/**
 * Send a notification payload to the corresponding n8n webhook.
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

  fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      event,
      ...payload,
      timestamp: new Date().toISOString(),
    }),
  }).catch((err) => {
    console.error(`[notify:${event}] Webhook failed:`, err);
  });
}
