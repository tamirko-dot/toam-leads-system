import { pool } from "../db";
import type { WebResearchClient } from "./client";
import { PROMPT_VERSION } from "./prompt";
import { getWebResearchEnabled, getWebResearchModel } from "../settings";

interface PendingLead {
  id: string;
  company_name: string;
  registration_number: string;
  contact_full_name: string;
}

async function fetchDueLeads(): Promise<PendingLead[]> {
  const result = await pool.query<PendingLead>(
    `select id, company_name, registration_number, contact_full_name
     from leads
     where web_research_status = 'pending' and is_spam = false and deleted_at is null
     order by created_at asc`
  );
  return result.rows;
}

/**
 * Processes every lead currently due for web research. Meant to be invoked
 * alongside D&B's processDueEnrichments from the same scheduled poller (see
 * app/api/enrichment/process/route.ts), run concurrently via Promise.all —
 * the two pipelines are independent and neither should block or delay the
 * other (client's explicit "parallel to / independent of D&B" requirement).
 * Each lead within this batch is also processed concurrently, since one
 * lead's research has no bearing on another's.
 */
export async function processDueWebResearch(client: WebResearchClient): Promise<{ processed: number; skipped: boolean }> {
  const enabled = await getWebResearchEnabled();
  if (!enabled) {
    // Feature toggle is off — leave due leads queued as 'pending' rather than
    // writing a terminal 'disabled' report, so they're picked up
    // automatically once an admin turns this on; no cost incurred while off.
    return { processed: 0, skipped: true };
  }

  const leads = await fetchDueLeads();
  const model = await getWebResearchModel();
  await Promise.all(leads.map((lead) => processOneLead(client, lead, model)));
  return { processed: leads.length, skipped: false };
}

async function processOneLead(client: WebResearchClient, lead: PendingLead, model: string): Promise<void> {
  const result = await client.research(
    {
      companyName: lead.company_name,
      registrationNumber: lead.registration_number,
      contactFullName: lead.contact_full_name,
    },
    model
  );

  if (result.status === "success") {
    const reportInsert = await pool.query<{ id: string }>(
      `insert into web_research_reports
         (lead_id, status, model, prompt_version, general_profile, notable_findings, red_flags, red_flag_count, input_tokens, output_tokens, cost_usd)
       values ($1, 'success', $2, $3, $4, $5, $6, $7, $8, $9, $10)
       returning id`,
      [
        lead.id,
        result.model ?? model,
        PROMPT_VERSION,
        result.generalProfile ?? "",
        JSON.stringify((result.notableFindings ?? []).map((f) => ({ text: f.text, source_url: f.sourceUrl }))),
        JSON.stringify((result.redFlags ?? []).map((f) => ({ description: f.description, source_url: f.sourceUrl }))),
        (result.redFlags ?? []).length,
        result.inputTokens ?? null,
        result.outputTokens ?? null,
        result.costUsd ?? null,
      ]
    );

    await pool.query(`update leads set web_research_status = 'success', web_research_report_id = $2 where id = $1`, [
      lead.id,
      reportInsert.rows[0].id,
    ]);
    await pool.query(`insert into activity_log (lead_id, user_id, event_type, metadata) values ($1, null, 'web_research_completed', $2)`, [
      lead.id,
      JSON.stringify({ red_flag_count: (result.redFlags ?? []).length, cost_usd: result.costUsd ?? null }),
    ]);
    return;
  }

  // Failed — graceful degradation: still record the attempt (status='failed')
  // so the UI can show "סריקת רשת לא הושלמה" instead of leaving the lead
  // stuck showing nothing, and so cost/attempt history stays auditable. No
  // retry/backoff here (unlike D&B) — the spec only asks for graceful
  // degradation on failure, not a retry policy.
  await pool.query(
    `insert into web_research_reports (lead_id, status, model, prompt_version, error_message, input_tokens, output_tokens, cost_usd)
     values ($1, 'failed', $2, $3, $4, $5, $6, $7)`,
    [lead.id, model, PROMPT_VERSION, result.errorMessage ?? null, result.inputTokens ?? null, result.outputTokens ?? null, result.costUsd ?? null]
  );
  await pool.query(`update leads set web_research_status = 'failed' where id = $1`, [lead.id]);
  await pool.query(`insert into activity_log (lead_id, user_id, event_type, metadata) values ($1, null, 'web_research_failed', $2)`, [
    lead.id,
    JSON.stringify({ reason: result.errorMessage ?? "unknown" }),
  ]);
}
