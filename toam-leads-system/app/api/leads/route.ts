import { NextResponse } from "next/server";
import { leadSubmissionSchema } from "@/lib/validation";
import { verifyCaptcha } from "@/lib/captcha";
import { getClientIp, hashIp } from "@/lib/ip";
import { countRecentSubmissionsByIp, persistLead, recordEmailSent, type SpamReason } from "@/lib/leadsRepository";
import { buildRawNotificationEmail } from "@/lib/emails/rawNotification";
import { buildConfirmationEmail } from "@/lib/emails/confirmation";
import { sendEmail } from "@/lib/emails/send";
import { config } from "@/lib/config";
import { getStaffNotificationEmails, getRateLimitMaxPerHour } from "@/lib/settings";

// A response indistinguishable from a real success is returned for every
// spam-classified submission (honeypot, rate limit, failed captcha) — per
// spec §4.5, blocked submissions must not trigger D&B or staff/applicant
// emails, and giving an attacker a different-looking response only teaches
// them what to iterate against. Legitimate rate-limited humans are rare
// (5/hour) and their attempt is still persisted (is_spam + reason), so staff
// can review it later if it ever matters.
const GENERIC_SUCCESS = NextResponse.json({ ok: true });

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "invalid_json" }, { status: 400 });
  }

  const parsed = leadSubmissionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: "validation_failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }
  const submission = parsed.data;

  const ip = getClientIp(request);
  const ipHash = hashIp(ip);
  const userAgent = request.headers.get("user-agent");

  let spamReason: SpamReason = null;

  // 1. Honeypot
  if (submission.website && submission.website.length > 0) {
    spamReason = "honeypot";
  }

  // 2. Rate limit (spec §4.3: max N submissions per IP per hour)
  if (!spamReason) {
    const [recentCount, rateLimitMax] = await Promise.all([countRecentSubmissionsByIp(ipHash, 1), getRateLimitMaxPerHour()]);
    if (recentCount >= rateLimitMax) {
      spamReason = "rate_limit";
    }
  }

  // 3. CAPTCHA (server-side, spec §4.1 — client-side alone is not sufficient)
  if (!spamReason) {
    const captchaOk = await verifyCaptcha(submission.turnstileToken, ip);
    if (!captchaOk) {
      spamReason = "captcha_failed";
    }
  }

  const result = await persistLead(submission, {
    ipHash,
    userAgent,
    consentTextVersion: config.consentTextVersion,
    spamReason,
  });

  if (spamReason) {
    return GENERIC_SUCCESS;
  }

  // Emails are sent AFTER the lead is safely persisted, and their failure must
  // never surface as a failure of the submission itself (spec: a lead must
  // never be lost / email failure is independent and logged, not fatal).
  const now = new Date();
  const rawNotification = buildRawNotificationEmail({
    leadId: result.leadId,
    submission,
    createdAt: now,
    isRepeatInquiry: result.isRepeatInquiry,
    isPossibleDuplicate: result.isPossibleDuplicate,
    priorLeadsCount: result.priorLeadsCount,
    lastPriorLeadDate: result.lastPriorLeadDate,
  });

  const staffRecipients = await getStaffNotificationEmails();
  await Promise.all(
    staffRecipients.map(async (recipient) => {
      const sendResult = await sendEmail({ to: recipient, subject: rawNotification.subject, html: rawNotification.html });
      await recordEmailSent({
        leadId: result.leadId,
        emailType: "raw_notification",
        recipientEmail: recipient,
        subject: rawNotification.subject,
        status: sendResult.status,
        providerMessageId: sendResult.providerMessageId,
        errorMessage: sendResult.errorMessage,
      });
    })
  );

  const confirmation = buildConfirmationEmail({ contactFullName: submission.contactFullName });
  const confirmationSendResult = await sendEmail({
    to: submission.contactEmail,
    subject: confirmation.subject,
    html: confirmation.html,
  });
  await recordEmailSent({
    leadId: result.leadId,
    emailType: "applicant_confirmation",
    recipientEmail: submission.contactEmail,
    subject: confirmation.subject,
    status: confirmationSendResult.status,
    providerMessageId: confirmationSendResult.providerMessageId,
    errorMessage: confirmationSendResult.errorMessage,
  });

  // D&B enrichment is intentionally not triggered here — parked until Phase 3.

  return GENERIC_SUCCESS;
}
