import { pool } from "../db";
import { sendEmail } from "../emails/send";
import { buildDnbOutageAlertEmail } from "../emails/failureAlert";
import { getStaffNotificationEmails, getDnbOutageThresholdHours } from "../settings";

/**
 * Spec §7: if D&B stays unreachable for more than N hours (configurable),
 * send ONE consolidated admin alert — not a repeat per lead. Dedup rule: only
 * send a new alert if none has been sent since the last successful D&B call
 * (or ever, if D&B has never succeeded) — so a single ongoing outage produces
 * exactly one alert, and a NEW outage after a recovery can alert again.
 */
export async function checkAndSendOutageAlert(): Promise<{ alertSent: boolean }> {
  const lastSuccess = await pool.query<{ created_at: Date | null }>(
    `select max(created_at) as created_at from dnb_call_log where status = 'success'`
  );
  const lastSuccessAt = lastSuccess.rows[0]?.created_at ?? null;

  const recentFailures = await pool.query<{ count: string; oldest: Date | null }>(
    `select count(*)::text as count, min(created_at) as oldest
     from dnb_call_log
     where status in ('failed', 'timeout', 'not_found')
       and created_at > coalesce($1, '-infinity'::timestamptz)`,
    [lastSuccessAt]
  );
  const failureCount = Number(recentFailures.rows[0].count);
  const oldestFailure = recentFailures.rows[0].oldest;

  if (failureCount === 0 || !oldestFailure) return { alertSent: false };

  const outageThresholdHours = await getDnbOutageThresholdHours();
  const outageHours = (Date.now() - oldestFailure.getTime()) / (1000 * 60 * 60);
  if (outageHours < outageThresholdHours) return { alertSent: false };

  const alreadyAlerted = await pool.query<{ count: string }>(
    `select count(*)::text as count from activity_log
     where event_type = 'email_sent'
       and metadata->>'email_type' = 'dnb_outage_alert'
       and created_at > coalesce($1, '-infinity'::timestamptz)`,
    [lastSuccessAt]
  );
  if (Number(alreadyAlerted.rows[0].count) > 0) return { alertSent: false };

  const queuedCount = await pool.query<{ count: string }>(
    `select count(*)::text as count from leads where enrichment_status in ('pending', 'manual_review')`
  );

  const email = buildDnbOutageAlertEmail({
    queuedLeadsCount: Number(queuedCount.rows[0].count),
    outageThresholdHours,
  });

  const recipients = await getStaffNotificationEmails();
  for (const recipient of recipients) {
    const sendResult = await sendEmail({ to: recipient, subject: email.subject, html: email.html });
    await pool.query(
      `insert into email_log (lead_id, email_type, recipient_email, subject, status, provider_message_id, error_message, sent_at)
       values (null, 'dnb_outage_alert', $1, $2, $3, $4, $5, case when $3 = 'sent' then now() else null end)`,
      [recipient, email.subject, sendResult.status, sendResult.providerMessageId ?? null, sendResult.errorMessage ?? null]
    );
    await pool.query(
      `insert into activity_log (lead_id, user_id, event_type, metadata) values (null, null, 'email_sent', $1)`,
      [JSON.stringify({ email_type: "dnb_outage_alert", recipient })]
    );
  }

  return { alertSent: true };
}
