import { pool } from "../db";
import { APPROVED_COMPONENTS, type DnbComponents } from "./types";
import type { DnbClient } from "./client";
import { findFreshCachedReport } from "./cache";
import { computeRisk } from "./riskEngine";
import { sendEmail } from "../emails/send";
import { buildEnrichedSummaryEmail } from "../emails/enrichedSummary";
import { buildFailureAlertEmail } from "../emails/failureAlert";
import { getStaffNotificationEmails, getRiskThresholds } from "../settings";
import { getWebResearchReport } from "../leadDetail";

// Spec §7: "Retry עד 3 ניסיונות עם backoff (1 / 5 / 15 דקות)" — read as 1
// initial attempt + 3 retries (4 tries total), with increasing backoff
// before each retry. After the 4th attempt fails, enrichment is exhausted.
const BACKOFF_MINUTES_BEFORE_ATTEMPT: Record<number, number> = { 2: 1, 3: 5, 4: 15 };
const MAX_ATTEMPTS = 4;

interface PendingLead {
  id: string;
  company_id: string;
  registration_number: string;
  contact_full_name: string;
  company_name: string;
  requested_amount: number;
  annual_revenue_range: string | null;
  enrichment_attempts: number;
  // Read opportunistically for the enriched summary email below — web
  // research runs on its own independent schedule (see lib/webResearch), so
  // this may still be null when D&B finishes first.
  web_research_report_id: string | null;
}

async function fetchDueLeads(): Promise<PendingLead[]> {
  const result = await pool.query<PendingLead>(
    `select id, company_id, registration_number, contact_full_name, company_name,
            requested_amount, annual_revenue_range, enrichment_attempts, web_research_report_id
     from leads
     where enrichment_status = 'pending'
       and (enrichment_next_retry_at is null or enrichment_next_retry_at <= now())
     order by created_at asc`
  );
  return result.rows;
}

/** Processes every lead currently due for enrichment. Meant to be invoked by
 * a scheduled poller (cron) — see app/api/enrichment/process/route.ts. There
 * is no in-request background processing here on purpose: serverless
 * functions can be torn down once a response is sent, so "fire and forget
 * inside the /api/leads handler" would be unreliable. Polling a `pending`
 * queue, as the spec's own retry/outage design already implies, is the
 * serverless-safe shape. */
export async function processDueEnrichments(client: DnbClient): Promise<{ processed: number }> {
  const leads = await fetchDueLeads();
  for (const lead of leads) {
    await processOneLead(client, lead);
  }
  return { processed: leads.length };
}

async function processOneLead(client: DnbClient, lead: PendingLead): Promise<void> {
  const cached = await findFreshCachedReport(lead.company_id);

  if (cached) {
    await applySuccessfulReport(lead, {
      reportId: cached.id,
      components: cached.rawResponse as DnbComponents,
      isFromCache: true,
      fetchedAt: cached.fetchedAt,
    });
    return;
  }

  const attemptNumber = lead.enrichment_attempts + 1;
  const result = await client.fetchReport(lead.registration_number, APPROVED_COMPONENTS);

  await pool.query(
    `insert into dnb_call_log (lead_id, company_id, registration_number, requested_components, initiated_by, attempt_number, status, error_message)
     values ($1, $2, $3, $4, 'system_auto', $5, $6, $7)`,
    [lead.id, lead.company_id, lead.registration_number, APPROVED_COMPONENTS, attemptNumber, result.status, result.errorMessage ?? null]
  );

  if (result.status === "success" || result.status === "partial") {
    const thresholds = await getRiskThresholds();
    const risk = computeRisk(result.components ?? {}, lead.annual_revenue_range ?? undefined, thresholds);
    const reportInsert = await pool.query<{ id: string }>(
      `insert into dnb_reports (company_id, fetched_at, call_status, components_requested, missing_components, raw_response_xml, raw_response, rank, score_current, max_credit, risk_indicator, red_flags)
       values ($1, now(), $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       returning id`,
      [
        lead.company_id,
        result.status,
        APPROVED_COMPONENTS,
        result.missingComponents ?? [],
        result.rawResponseXml ?? "",
        JSON.stringify(result.components ?? {}),
        result.components?.rank?.rank ?? null,
        result.components?.scoreCurrent?.companyScore ? Number(result.components.scoreCurrent.companyScore) || null : null,
        result.components?.maxCredit?.maxCreditAmount ?? null,
        risk.indicator,
        JSON.stringify(risk.redFlags),
      ]
    );

    await applySuccessfulReport(lead, {
      reportId: reportInsert.rows[0].id,
      components: result.components ?? {},
      isFromCache: false,
      fetchedAt: new Date(),
    });
    return;
  }

  // not_found / failed
  if (result.status === "not_found" || attemptNumber >= MAX_ATTEMPTS) {
    await pool.query(
      `update leads set enrichment_status = 'manual_review', enrichment_attempts = $2, enrichment_last_attempt_at = now()
       where id = $1`,
      [lead.id, attemptNumber]
    );
    await pool.query(
      `insert into activity_log (lead_id, user_id, event_type, metadata) values ($1, null, 'enrichment_failed', $2)`,
      [lead.id, JSON.stringify({ reason: result.status, attempts: attemptNumber })]
    );
    const failureEmail = buildFailureAlertEmail({
      leadId: lead.id,
      companyName: lead.company_name,
      registrationNumber: lead.registration_number,
      reason: result.status === "not_found" ? "not_found" : result.errorMessage?.includes("timeout") ? "timeout" : "error",
    });
    const recipients = await getStaffNotificationEmails();
    const sendResult = await sendEmail({ to: recipients[0] ?? "", subject: failureEmail.subject, html: failureEmail.html });
    await logEmail(lead.id, "failure_alert", recipients[0] ?? "", failureEmail.subject, sendResult);
    return;
  }

  const backoffMinutes = BACKOFF_MINUTES_BEFORE_ATTEMPT[attemptNumber + 1] ?? 15;
  await pool.query(
    `update leads
     set enrichment_attempts = $2, enrichment_last_attempt_at = now(),
         enrichment_next_retry_at = now() + ($3 || ' minutes')::interval
     where id = $1`,
    [lead.id, attemptNumber, backoffMinutes]
  );
  await pool.query(
    `insert into activity_log (lead_id, user_id, event_type, metadata) values ($1, null, 'enrichment_queued', $2)`,
    [lead.id, JSON.stringify({ attempt: attemptNumber, retry_in_minutes: backoffMinutes })]
  );
}

/**
 * "Refresh D&B report" admin action (spec §9.3) — the ONLY path that bypasses
 * the 30-day cache and triggers a new paid call, and only after the UI's
 * cost-confirmation dialog. Distinct from processOneLead: this always calls
 * out, never reuses a cached report.
 */
export async function refreshReportForLead(client: DnbClient, leadId: string, userId: string): Promise<{ success: boolean }> {
  const leadResult = await pool.query<PendingLead & { company_id: string }>(
    `select id, company_id, registration_number, contact_full_name, company_name, requested_amount, annual_revenue_range, enrichment_attempts, web_research_report_id
     from leads where id = $1`,
    [leadId]
  );
  const lead = leadResult.rows[0];
  if (!lead) return { success: false };

  const result = await client.fetchReport(lead.registration_number, APPROVED_COMPONENTS);

  await pool.query(
    `insert into dnb_call_log (lead_id, company_id, registration_number, requested_components, initiated_by, initiated_by_user_id, attempt_number, status, error_message, cost_confirmed)
     values ($1, $2, $3, $4, 'admin_refresh', $5, 1, $6, $7, true)`,
    [lead.id, lead.company_id, lead.registration_number, APPROVED_COMPONENTS, userId, result.status, result.errorMessage ?? null]
  );

  if (result.status !== "success" && result.status !== "partial") {
    return { success: false };
  }

  const thresholds = await getRiskThresholds();
  const risk = computeRisk(result.components ?? {}, lead.annual_revenue_range ?? undefined, thresholds);
  const reportInsert = await pool.query<{ id: string }>(
    `insert into dnb_reports (company_id, fetched_at, call_status, components_requested, missing_components, raw_response_xml, raw_response, rank, score_current, max_credit, risk_indicator, red_flags)
     values ($1, now(), $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     returning id`,
    [
      lead.company_id,
      result.status,
      APPROVED_COMPONENTS,
      result.missingComponents ?? [],
      result.rawResponseXml ?? "",
      JSON.stringify(result.components ?? {}),
      result.components?.rank?.rank ?? null,
      result.components?.scoreCurrent?.companyScore ? Number(result.components.scoreCurrent.companyScore) || null : null,
      result.components?.maxCredit?.maxCreditAmount ?? null,
      risk.indicator,
      JSON.stringify(risk.redFlags),
    ]
  );

  await applySuccessfulReport(lead, {
    reportId: reportInsert.rows[0].id,
    components: result.components ?? {},
    isFromCache: false,
    fetchedAt: new Date(),
  });
  await pool.query(
    `insert into activity_log (lead_id, user_id, event_type, metadata) values ($1, $2, 'report_refreshed', $3)`,
    [lead.id, userId, JSON.stringify({ risk_indicator: risk.indicator })]
  );

  return { success: true };
}

async function applySuccessfulReport(
  lead: PendingLead,
  report: { reportId: string; components: DnbComponents; isFromCache: boolean; fetchedAt: Date }
): Promise<void> {
  const thresholds = await getRiskThresholds();
  const risk = computeRisk(report.components, lead.annual_revenue_range ?? undefined, thresholds);

  await pool.query(
    `update leads
     set enrichment_status = 'success', dnb_report_id = $2, risk_indicator = $3, risk_red_flags = $4,
         enrichment_last_attempt_at = now()
     where id = $1`,
    [lead.id, report.reportId, risk.indicator, JSON.stringify(risk.redFlags)]
  );
  await pool.query(
    `insert into activity_log (lead_id, user_id, event_type, metadata) values ($1, null, 'enrichment_success', $2)`,
    [lead.id, JSON.stringify({ from_cache: report.isFromCache, risk_indicator: risk.indicator })]
  );

  const webResearch = lead.web_research_report_id ? await getWebResearchReport(lead.web_research_report_id) : null;

  const email = buildEnrichedSummaryEmail({
    leadId: lead.id,
    companyName: lead.company_name,
    registrationNumber: lead.registration_number,
    requestedAmount: lead.requested_amount,
    components: report.components,
    risk,
    isFromCache: report.isFromCache,
    reportFetchedAt: report.fetchedAt,
    webResearch,
  });

  const recipients = await getStaffNotificationEmails();
  for (const recipient of recipients) {
    const sendResult = await sendEmail({ to: recipient, subject: email.subject, html: email.html });
    await logEmail(lead.id, "enriched_summary", recipient, email.subject, sendResult);
  }
}

async function logEmail(
  leadId: string,
  emailType: "enriched_summary" | "failure_alert",
  recipient: string,
  subject: string,
  sendResult: { status: "sent" | "failed"; providerMessageId?: string; errorMessage?: string }
): Promise<void> {
  await pool.query(
    `insert into email_log (lead_id, email_type, recipient_email, subject, status, provider_message_id, error_message, sent_at)
     values ($1, $2, $3, $4, $5, $6, $7, case when $5 = 'sent' then now() else null end)`,
    [leadId, emailType, recipient, subject, sendResult.status, sendResult.providerMessageId ?? null, sendResult.errorMessage ?? null]
  );
  await pool.query(
    `insert into activity_log (lead_id, user_id, event_type, metadata)
     values ($1, null, $2, $3)`,
    [leadId, sendResult.status === "sent" ? "email_sent" : "email_send_failed", JSON.stringify({ email_type: emailType, recipient })]
  );
}
