import { emailShell, fieldRow, escapeHtml } from "./shell";
import { businessSectorLabels, financingTypeLabels, annualRevenueRangeLabels, label, formatILS } from "../labels";
import type { LeadSubmission } from "../validation";

export interface RawNotificationInput {
  leadId: string;
  submission: LeadSubmission;
  createdAt: Date;
  isRepeatInquiry: boolean;
  isPossibleDuplicate: boolean;
  priorLeadsCount: number;
  lastPriorLeadDate: Date | null;
}

export function buildRawNotificationEmail(input: RawNotificationInput): { subject: string; html: string } {
  const { submission } = input;
  const amountLabel = formatILS(submission.requestedAmount);
  const subject = `פנייה חדשה מהאתר — ${submission.companyName} — ${label(
    financingTypeLabels,
    submission.financingType
  )} — ${amountLabel}`;

  const repeatBanner = input.isRepeatInquiry
    ? `<tr><td style="padding:0 0 16px 0;" align="right">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#fff4e5; border-right:4px solid #d3af5c; border-radius:4px;">
          <tr><td style="padding:12px 16px; color:#7a5b00; font-size:14px;" align="right">
            <strong>פנייה חוזרת</strong> — לחברה זו ${input.priorLeadsCount} פניות קודמות${
        input.lastPriorLeadDate
          ? `, האחרונה בתאריך ${formatDate(input.lastPriorLeadDate)}`
          : ""
      }.
          </td></tr>
        </table>
      </td></tr>`
    : "";

  const duplicateBanner = input.isPossibleDuplicate
    ? `<tr><td style="padding:0 0 16px 0;" align="right">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#fdecea; border-right:4px solid #c0392b; border-radius:4px;">
          <tr><td style="padding:12px 16px; color:#8b1a1a; font-size:14px;" align="right">
            <strong>חשד להגשה כפולה</strong> — נמצאה פנייה נוספת מאותו ח.פ. ואיש קשר תואם ב-24 השעות האחרונות. לבדיקת הנציג.
          </td></tr>
        </table>
      </td></tr>`
    : "";

  const bodyHtml = `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" dir="rtl">
      <tr><td style="padding:0 0 16px 0; font-size:16px; color:#111111;" align="right">
        <strong>פנייה חדשה מהאתר</strong> · מזהה פנייה: ${escapeHtml(input.leadId)} · ${formatDateTime(input.createdAt)}
      </td></tr>
      ${repeatBanner}
      ${duplicateBanner}
      <tr><td style="padding:8px 0 4px 0; color:${"#00433c"}; font-size:14px; font-weight:bold;" align="right">איש קשר</td></tr>
      <tr><td>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          ${fieldRow("שם מלא", submission.contactFullName)}
          ${fieldRow("טלפון", submission.contactPhone)}
          ${fieldRow("אימייל", submission.contactEmail)}
          ${fieldRow("תפקיד", submission.contactRole || "—")}
        </table>
      </td></tr>
      <tr><td style="padding:16px 0 4px 0; color:#00433c; font-size:14px; font-weight:bold;" align="right">פרטי העסק</td></tr>
      <tr><td>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          ${fieldRow("שם החברה", submission.companyName)}
          ${fieldRow("ח.פ.", submission.registrationNumber)}
          ${fieldRow("תחום פעילות", label(businessSectorLabels, submission.businessSector))}
          ${fieldRow("מחזור שנתי משוער", label(annualRevenueRangeLabels, submission.annualRevenueRange))}
        </table>
      </td></tr>
      <tr><td style="padding:16px 0 4px 0; color:#00433c; font-size:14px; font-weight:bold;" align="right">בקשת האשראי</td></tr>
      <tr><td>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          ${fieldRow("סוג מימון", label(financingTypeLabels, submission.financingType))}
          ${fieldRow("סכום מבוקש", amountLabel)}
          ${fieldRow("מטרת האשראי", submission.financingPurpose || "—")}
        </table>
      </td></tr>
      <tr><td style="padding:20px 0 0 0; color:#888888; font-size:12px;" align="right">
        דוח מידע עסקי (D&amp;B) יישלח במייל נפרד תוך מספר דקות.
      </td></tr>
    </table>`;

  return { subject, html: emailShell({ title: subject, bodyHtml }) };
}

function formatDate(d: Date): string {
  return new Intl.DateTimeFormat("he-IL", { dateStyle: "medium" }).format(d);
}

function formatDateTime(d: Date): string {
  return new Intl.DateTimeFormat("he-IL", { dateStyle: "medium", timeStyle: "short" }).format(d);
}
