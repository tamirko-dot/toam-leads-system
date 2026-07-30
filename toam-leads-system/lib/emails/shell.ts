// Table-based layout + inline CSS throughout, per spec §6: this has to survive
// Outlook desktop's Word rendering engine, not just modern browsers/Gmail.
// No flexbox/grid, no external stylesheet, no CSS custom properties (Outlook
// strips <style> blocks in many configurations) — every rule is inline.

const BRAND_ACCENT = "#00433c"; // dark green — matches toam.co.il --color--accent
const BRAND_GOLD = "#d3af5c"; // matches toam.co.il --color--main
const BRAND_CREAM = "#e5d9b7";

export function emailShell(opts: { title: string; bodyHtml: string }): string {
  return `<!DOCTYPE html>
<html dir="rtl" lang="he">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${escapeHtml(opts.title)}</title>
</head>
<body style="margin:0; padding:0; background-color:#f4f4f4;" dir="rtl">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f4f4f4; padding:24px 0;">
  <tr>
    <td align="center">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="background-color:#ffffff; border-radius:8px; overflow:hidden; font-family:Arial, Helvetica, sans-serif;" dir="rtl">
        <tr>
          <td style="background-color:${BRAND_ACCENT}; padding:20px 24px;" align="right">
            <span style="color:${BRAND_CREAM}; font-size:18px; font-weight:bold;">תואם מימון</span>
          </td>
        </tr>
        <tr>
          <td style="padding:24px;" align="right">
            ${opts.bodyHtml}
          </td>
        </tr>
        <tr>
          <td style="background-color:#fafafa; padding:16px 24px; border-top:1px solid #eeeeee;" align="right">
            <span style="color:#999999; font-size:12px;">תואם מימון בע&quot;מ · 073-2628153 · toam.co.il</span>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>`;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function fieldRow(label: string, value: string): string {
  return `<tr>
    <td style="padding:6px 0; color:#666666; font-size:14px; width:140px; vertical-align:top;" align="right">${escapeHtml(label)}</td>
    <td style="padding:6px 0; color:#111111; font-size:14px; font-weight:bold;" align="right">${escapeHtml(value)}</td>
  </tr>`;
}

export const brand = { accent: BRAND_ACCENT, gold: BRAND_GOLD, cream: BRAND_CREAM };
