import type { PoolClient } from "pg";
import { pool } from "./db";
import type { LeadSubmission } from "./validation";

export type SpamReason = "honeypot" | "rate_limit" | "captcha_failed" | null;

export interface NewLeadResult {
  leadId: string;
  companyId: string;
  isRepeatInquiry: boolean;
  isPossibleDuplicate: boolean;
  priorLeadsCount: number;
  lastPriorLeadDate: Date | null;
}

async function findOrCreateCompany(
  client: PoolClient,
  registrationNumber: string,
  companyName: string
): Promise<{ id: string; isNew: boolean }> {
  const existing = await client.query<{ id: string }>(
    `select id from companies where registration_number = $1`,
    [registrationNumber]
  );
  if (existing.rows.length > 0) {
    return { id: existing.rows[0].id, isNew: false };
  }
  const inserted = await client.query<{ id: string }>(
    `insert into companies (registration_number, company_name) values ($1, $2) returning id`,
    [registrationNumber, companyName]
  );
  return { id: inserted.rows[0].id, isNew: true };
}

export async function countRecentSubmissionsByIp(ipHash: string, withinHours: number): Promise<number> {
  const result = await pool.query<{ count: string }>(
    `select count(*)::text as count from leads where ip_hash = $1 and created_at > now() - ($2 || ' hours')::interval`,
    [ipHash, withinHours]
  );
  return Number(result.rows[0].count);
}

async function getPriorLeadsSummary(
  client: PoolClient,
  companyId: string
): Promise<{ count: number; lastDate: Date | null }> {
  const result = await client.query<{ count: string; last_date: Date | null }>(
    `select count(*)::text as count, max(created_at) as last_date from leads where company_id = $1`,
    [companyId]
  );
  return { count: Number(result.rows[0].count), lastDate: result.rows[0].last_date };
}

async function findRapidDuplicate(
  client: PoolClient,
  companyId: string,
  contactEmail: string,
  contactPhone: string,
  withinHours: number
): Promise<string | null> {
  const result = await client.query<{ id: string }>(
    `select id from leads
     where company_id = $1
       and (contact_email = $2 or contact_phone = $3)
       and created_at > now() - ($4 || ' hours')::interval
     order by created_at desc
     limit 1`,
    [companyId, contactEmail, contactPhone, withinHours]
  );
  return result.rows[0]?.id ?? null;
}

/**
 * Persists a lead submission (spam or legitimate — spam-flagged submissions are
 * still recorded, per the is_spam/spam_reason columns, just excluded from
 * enrichment and staff/applicant emails). Runs as a single transaction so the
 * company lookup, duplicate checks, and lead insert are consistent.
 */
export async function persistLead(
  submission: LeadSubmission,
  meta: {
    ipHash: string;
    userAgent: string | null;
    consentTextVersion: string;
    spamReason: SpamReason;
  }
): Promise<NewLeadResult> {
  const client = await pool.connect();
  try {
    await client.query("begin");

    const company = await findOrCreateCompany(client, submission.registrationNumber, submission.companyName);
    const { count: priorLeadsCount, lastDate: lastPriorLeadDate } = await getPriorLeadsSummary(client, company.id);
    const isRepeatInquiry = priorLeadsCount > 0;

    const duplicateLeadId = await findRapidDuplicate(
      client,
      company.id,
      submission.contactEmail,
      submission.contactPhone,
      24
    );
    const isPossibleDuplicate = duplicateLeadId !== null;

    const statusResult = await client.query<{ id: string }>(
      `select id from lead_statuses where key = 'new'`
    );
    const newStatusId = statusResult.rows[0].id;

    const isSpam = meta.spamReason !== null;

    const leadResult = await client.query<{ id: string }>(
      `insert into leads (
        company_id, registration_number,
        contact_full_name, contact_phone, contact_email, contact_role,
        company_name, business_sector, annual_revenue_range,
        financing_type, requested_amount, financing_purpose,
        consent_accepted, consent_text_version, consent_at,
        utm, referrer_url, ip_hash, user_agent,
        is_spam, spam_reason,
        is_repeat_inquiry, is_possible_duplicate, duplicate_of_lead_id,
        enrichment_status, status_id
      ) values (
        $1, $2,
        $3, $4, $5, $6,
        $7, $8, $9,
        $10, $11, $12,
        $13, $14, now(),
        $15, $16, $17, $18,
        $19, $20,
        $21, $22, $23,
        $24, $25
      ) returning id`,
      [
        company.id, submission.registrationNumber,
        submission.contactFullName, submission.contactPhone, submission.contactEmail,
        submission.contactRole || null,
        submission.companyName, submission.businessSector, submission.annualRevenueRange || null,
        submission.financingType, submission.requestedAmount,
        submission.financingPurpose || null,
        submission.consentAccepted, meta.consentTextVersion,
        JSON.stringify(submission.utm ?? {}), submission.referrerUrl || null,
        meta.ipHash, meta.userAgent,
        isSpam, meta.spamReason,
        isRepeatInquiry, isPossibleDuplicate, duplicateLeadId,
        isSpam ? "not_applicable_spam" : "pending", newStatusId,
      ]
    );
    const leadId = leadResult.rows[0].id;

    await client.query(
      `insert into activity_log (lead_id, user_id, event_type, metadata) values ($1, null, 'lead_created', $2)`,
      [leadId, JSON.stringify({ is_spam: isSpam, spam_reason: meta.spamReason })]
    );

    await client.query("commit");

    return {
      leadId,
      companyId: company.id,
      isRepeatInquiry,
      isPossibleDuplicate,
      priorLeadsCount,
      lastPriorLeadDate,
    };
  } catch (err) {
    await client.query("rollback");
    throw err;
  } finally {
    client.release();
  }
}

export async function recordEmailSent(entry: {
  leadId: string;
  emailType: "raw_notification" | "enriched_summary" | "failure_alert" | "applicant_confirmation";
  recipientEmail: string;
  subject: string;
  status: "sent" | "failed";
  providerMessageId?: string;
  errorMessage?: string;
}): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query(
      `insert into email_log (lead_id, email_type, recipient_email, subject, status, provider_message_id, error_message, sent_at)
       values ($1, $2, $3, $4, $5, $6, $7, case when $5 = 'sent' then now() else null end)`,
      [
        entry.leadId,
        entry.emailType,
        entry.recipientEmail,
        entry.subject,
        entry.status,
        entry.providerMessageId ?? null,
        entry.errorMessage ?? null,
      ]
    );
    await client.query(
      `insert into activity_log (lead_id, user_id, event_type, metadata)
       values ($1, null, $2, $3)`,
      [
        entry.leadId,
        entry.status === "sent" ? "email_sent" : "email_send_failed",
        JSON.stringify({ email_type: entry.emailType, recipient: entry.recipientEmail }),
      ]
    );
    await client.query("commit");
  } catch (err) {
    await client.query("rollback");
    throw err;
  } finally {
    client.release();
  }
}
