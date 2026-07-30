import { emailShell, fieldRow } from "./shell";
import { config } from "../config";

export function buildFailureAlertEmail(input: {
  leadId: string;
  companyName: string;
  registrationNumber: string;
  reason: "not_found" | "error" | "timeout";
}): { subject: string; html: string } {
  const subject = `⚠ פנייה חדשה — ${input.companyName} — נדרשת בדיקה ידנית (העשרת D&B נכשלה)`;

  const reasonText =
    input.reason === "not_found"
      ? "החברה לא אותרה במאגר D&B"
      : input.reason === "timeout"
        ? "פסק זמן בקריאה לשירות D&B"
        : "שגיאה בקריאה לשירות D&B";

  const deepLink = `${config.appBaseUrl}/admin/leads/${input.leadId}`;

  const bodyHtml = `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" dir="rtl">
      <tr><td style="padding:0 0 16px 0; font-size:16px; color:#b3261e; font-weight:bold;" align="right">
        נדרשת בדיקה ידנית — העשרת D&amp;B נכשלה
      </td></tr>
      <tr><td>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          ${fieldRow("שם החברה", input.companyName)}
          ${fieldRow("ח.פ.", input.registrationNumber)}
          ${fieldRow("סיבת הכשל", reasonText)}
        </table>
      </td></tr>
      <tr><td style="padding:20px 0 0 0;" align="right">
        <a href="${deepLink}" style="display:inline-block; background-color:#00433c; color:#e5d9b7; padding:10px 20px; border-radius:4px; text-decoration:none; font-size:14px;">צפייה בליד בממשק</a>
      </td></tr>
    </table>`;

  return { subject, html: emailShell({ title: subject, bodyHtml }) };
}

export function buildDnbOutageAlertEmail(input: { queuedLeadsCount: number; outageThresholdHours: number }): {
  subject: string;
  html: string;
} {
  const subject = "התראת מערכת — עיכוב בהעשרת D&B";
  const bodyHtml = `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" dir="rtl">
      <tr><td style="font-size:15px; color:#111111; line-height:1.6;" align="right">
        שירות D&amp;B אינו זמין מעל ${input.outageThresholdHours} שעות. לידים ממשיכים להתקבל ולהישמר כרגיל,
        אך העשרת המידע העסקי מתעכבת.<br><br>
        <strong>${input.queuedLeadsCount}</strong> לידים ממתינים כעת להעשרה.
        עם חזרת השירות, הלידים בתור יועשרו אוטומטית לפי הסדר.
      </td></tr>
    </table>`;
  return { subject, html: emailShell({ title: subject, bodyHtml }) };
}
