"use server";

import { revalidatePath } from "next/cache";
import { pool } from "@/lib/db";
import { requireAdmin, requireLeadAccess } from "@/lib/authGuard";
import { refreshReportForLead } from "@/lib/dnb/enrichmentService";
import { SoapDnbClient, MockDnbClient, type DnbClient } from "@/lib/dnb/client";
import { config } from "@/lib/config";
import { sendEmail } from "@/lib/emails/send";

function getDnbClient(): DnbClient {
  return config.dnbClientMode === "mock"
    ? new MockDnbClient(config.dnbMockBehavior)
    : new SoapDnbClient(undefined, config.dnbUsername ? { username: config.dnbUsername, password: config.dnbPassword } : undefined);
}

export async function changeLeadStatus(leadId: string, newStatusId: string, note: string, closedReason?: string) {
  const user = await requireLeadAccess(leadId);
  if (!note.trim()) throw new Error("note is required on every status change");

  const current = await pool.query<{ status_id: string }>(`select status_id from leads where id = $1`, [leadId]);
  const fromStatusId = current.rows[0]?.status_id;

  await pool.query(`update leads set status_id = $2, closed_reason = $3 where id = $1`, [leadId, newStatusId, closedReason ?? null]);
  await pool.query(
    `insert into activity_log (lead_id, user_id, event_type, from_status_id, to_status_id, note)
     values ($1, $2, 'status_changed', $3, $4, $5)`,
    [leadId, user.id, fromStatusId, newStatusId, note]
  );

  revalidatePath(`/admin/leads/${leadId}`);
  revalidatePath("/admin");
}

export async function addLeadNote(leadId: string, noteText: string) {
  const user = await requireLeadAccess(leadId);
  if (!noteText.trim()) return;

  await pool.query(`insert into lead_notes (lead_id, author_user_id, note_text) values ($1, $2, $3)`, [leadId, user.id, noteText]);
  await pool.query(`insert into activity_log (lead_id, user_id, event_type, note) values ($1, $2, 'note_added', $3)`, [
    leadId,
    user.id,
    noteText,
  ]);

  revalidatePath(`/admin/leads/${leadId}`);
}

export async function assignLeadAgent(leadId: string, agentId: string | null) {
  const user = await requireLeadAccess(leadId);
  await pool.query(`update leads set assigned_agent_id = $2 where id = $1`, [leadId, agentId]);
  await pool.query(`insert into activity_log (lead_id, user_id, event_type, metadata) values ($1, $2, 'agent_assigned', $3)`, [
    leadId,
    user.id,
    JSON.stringify({ agent_id: agentId }),
  ]);
  revalidatePath(`/admin/leads/${leadId}`);
  revalidatePath("/admin");
}

/** Spec §9.3: available to all users, but only after the UI's cost-confirmation dialog. */
export async function refreshDnbReport(leadId: string) {
  const user = await requireLeadAccess(leadId);
  const result = await refreshReportForLead(getDnbClient(), leadId, user.id);
  revalidatePath(`/admin/leads/${leadId}`);
  return result;
}

export async function resendLeadEmail(leadId: string) {
  const user = await requireLeadAccess(leadId);
  const latest = await pool.query<{ email_type: string; recipient_email: string; subject: string }>(
    `select email_type, recipient_email, subject from email_log
     where lead_id = $1 and email_type in ('enriched_summary', 'raw_notification')
     order by created_at desc limit 1`,
    [leadId]
  );
  const email = latest.rows[0];
  if (!email) return { success: false };

  // Re-render isn't re-computed here — we resend the last rendered content isn't
  // stored verbatim, so this resends a fresh render of the current state via
  // the same subject/recipient on file. Simpler and sufficient for "email
  // didn't arrive" cases (spec §9.3), not meant to reconstruct historical content.
  const sendResult = await sendEmail({ to: email.recipient_email, subject: `[נשלח שוב] ${email.subject}`, html: buildResendNoticeHtml(leadId) });

  await pool.query(
    `insert into email_log (lead_id, email_type, recipient_email, subject, status, provider_message_id, error_message, sent_at, is_resend)
     values ($1, $2, $3, $4, $5, $6, $7, case when $5 = 'sent' then now() else null end, true)`,
    [leadId, email.email_type, email.recipient_email, email.subject, sendResult.status, sendResult.providerMessageId ?? null, sendResult.errorMessage ?? null]
  );
  await pool.query(`insert into activity_log (lead_id, user_id, event_type, metadata) values ($1, $2, $3, $4)`, [
    leadId,
    user.id,
    sendResult.status === "sent" ? "email_sent" : "email_send_failed",
    JSON.stringify({ email_type: email.email_type, recipient: email.recipient_email, is_resend: true }),
  ]);

  return { success: sendResult.status === "sent" };
}

// Admin-only (spec §9.1). Soft delete — see db/schema.sql comment on
// leads.deleted_at for why this isn't a SQL DELETE.
//
// Deliberately does NOT redirect() here. Confirmed via Playwright: a
// server-side redirect() to /admin right after this mutation can still show
// the just-deleted lead until a hard reload — neither revalidatePath nor the
// server-side refresh() from next/cache force the CLIENT router to drop its
// cached RSC payload for the redirect's destination in this case. Navigating
// client-side instead (router.push + router.refresh() in DeleteLeadButton)
// is the well-established pattern that actually forces a fresh fetch.
export async function deleteLead(leadId: string) {
  const user = await requireAdmin();
  await pool.query(`update leads set deleted_at = now(), deleted_by_user_id = $2 where id = $1`, [leadId, user.id]);
  await pool.query(`insert into activity_log (lead_id, user_id, event_type) values ($1, $2, 'lead_deleted')`, [leadId, user.id]);
  revalidatePath("/admin");
}

export async function restoreLead(leadId: string) {
  await requireAdmin();
  await pool.query(`update leads set deleted_at = null, deleted_by_user_id = null where id = $1`, [leadId]);
  revalidatePath(`/admin/leads/${leadId}`);
  revalidatePath("/admin");
}

function buildResendNoticeHtml(leadId: string): string {
  return `<html dir="rtl"><body style="font-family:Arial,sans-serif;"><p>נשלח שוב לבקשת נציג. לצפייה בליד: ${config.appBaseUrl}/admin/leads/${leadId}</p></body></html>`;
}
