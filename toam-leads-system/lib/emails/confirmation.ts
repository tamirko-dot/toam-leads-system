import { emailShell } from "./shell";

// Spec §6 email #4: the applicant NEVER receives any D&B data — this is the
// entire content, on purpose, nothing more.
export function buildConfirmationEmail(input: { contactFullName: string }): { subject: string; html: string } {
  const subject = "תודה על פנייתך לתואם מימון";
  const bodyHtml = `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" dir="rtl">
      <tr><td style="font-size:15px; color:#111111; line-height:1.6; padding-bottom:16px;" align="right">
        שלום ${escapeName(input.contactFullName)},<br><br>
        תודה שפנית לתואם. פנייתך התקבלה ונציג מטעמנו יחזור אליך בהקדם.
      </td></tr>
      <tr><td style="font-size:14px; color:#444444; line-height:1.6;" align="right">
        לבירורים נוספים ניתן ליצור קשר בטלפון 073-2628153.
      </td></tr>
    </table>`;
  return { subject, html: emailShell({ title: subject, bodyHtml }) };
}

function escapeName(name: string): string {
  return name.replace(/</g, "").replace(/>/g, "");
}
