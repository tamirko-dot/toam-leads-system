import { emailShell, fieldRow, escapeHtml } from "./shell";
import { formatILS } from "../labels";
import type { DnbComponents } from "../dnb/types";
import type { RiskIndicator, RedFlag } from "../dnb/riskEngine";
import type { WebResearchReportView } from "../leadDetail";
import { config } from "../config";

// Always shown regardless of what the model returned — same disclaimer as
// components/admin/WebResearchRenderer.tsx, enforced here rather than left
// to the prompt so it can never be omitted by model behavior.
const WEB_RESEARCH_DISCLAIMER = "מידע זה נאסף אוטומטית ממקורות פומביים ברשת ואינו מאומת — לשימוש כחומר רקע בלבד.";

const INDICATOR_META: Record<RiskIndicator, { emoji: string; label: string; color: string }> = {
  green: { emoji: "🟢", label: "סיכון נמוך", color: "#1e7d34" },
  yellow: { emoji: "🟡", label: "סיכון בינוני", color: "#a06a00" },
  red: { emoji: "🔴", label: "סיכון גבוה", color: "#b3261e" },
  gray: { emoji: "⚪", label: "לא ניתן לדרג — דורש בדיקה ידנית", color: "#666666" },
};

export interface EnrichedSummaryInput {
  leadId: string;
  companyName: string;
  registrationNumber: string;
  requestedAmount: number;
  components: DnbComponents;
  risk: { indicator: RiskIndicator; redFlags: RedFlag[] };
  isFromCache: boolean;
  reportFetchedAt: Date;
  // Best-effort snapshot only: D&B enrichment and the AI web-research agent
  // run independently/asynchronously (client's "parallel to D&B" rule), so
  // this email — sent the moment D&B completes — includes web research
  // findings only if they already exist at that moment. Omitted (not shown
  // as "pending") otherwise; the lead detail page always reflects live
  // status regardless of what shipped in this email.
  webResearch?: WebResearchReportView | null;
}

export function buildEnrichedSummaryEmail(input: EnrichedSummaryInput): { subject: string; html: string } {
  const meta = INDICATOR_META[input.risk.indicator];
  const subject = `דוח D&B — ${input.companyName} (ח.פ. ${input.registrationNumber}) — ${meta.emoji}`;
  const c = input.components;

  const redFlagsHtml = input.risk.redFlags.length
    ? `<tr><td style="padding:0 0 16px 0;" align="right">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#fdecea; border-right:4px solid #b3261e; border-radius:4px;">
          <tr><td style="padding:12px 16px;" align="right">
            <strong style="color:#8b1a1a;">דגלים אדומים</strong>
            <ul style="margin:8px 0 0 0; padding-inline-start:20px; color:#8b1a1a; font-size:14px;">
              ${input.risk.redFlags.map((f) => `<li>${escapeHtml(f.description)}</li>`).join("")}
            </ul>
          </td></tr>
        </table>
      </td></tr>`
    : "";

  const cacheNoticeHtml = input.isFromCache
    ? `<tr><td style="padding:0 0 12px 0; color:#666666; font-size:13px;" align="right">
        דוח מיום ${formatDate(input.reportFetchedAt)} (מהמטמון)
      </td></tr>`
    : "";

  const amountLabel = formatILS(input.requestedAmount);
  const maxCreditText = c.maxCredit ? `${c.maxCredit.maxCreditAmount.toLocaleString("he-IL")} ₪` : "לא זמין";

  const scoreTrendMap: Record<string, string> = { "1": "יציבה", "2": "עולה", "3": "יורדת" };
  const trendText = c.rank?.trendCode ? (scoreTrendMap[c.rank.trendCode] ?? c.rank.trendDesc ?? "—") : "—";

  const coreTableHtml = `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
      ${fieldRow("ציון סקור נוכחי", c.scoreCurrent?.companyScore ?? "—")}
      ${fieldRow("מגמת ציון (18 חודשים)", trendText)}
      ${fieldRow("מצב כללי", c.rank?.generalDesc ?? "—")}
      ${fieldRow("דירוג D&B", c.rank?.rankDesc ?? c.rank?.rank ?? "—")}
      ${fieldRow("ישות משפטית וסטטוס", c.legalStatusExt?.legalStatusDescription ?? "—")}
      ${fieldRow("שנת הקמה", c.legalStatusExt?.establishYear ? String(c.legalStatusExt.establishYear) : "—")}
      ${fieldRow("תחומי עיסוק", (c.sic ?? []).map((s) => s.desc).join(", ") || "—")}
      ${fieldRow("מספר מועסקים", c.employees?.employeeNo ? String(c.employees.employeeNo) : "—")}
    </table>`;

  const suppliersHtml = (c.suppliersReports ?? []).length
    ? `<tr><td style="padding:16px 0 4px 0; color:#00433c; font-size:14px; font-weight:bold;" align="right">מוסר תשלומים</td></tr>
       <tr><td style="font-size:13px; color:#333333;" align="right">
         ${(c.suppliersReports ?? [])
           .slice(0, 5)
           .map((r) => `${escapeHtml(r.paymentTypeDescription ?? "—")}${r.daysArrears ? ` · ${r.daysArrears} ימי פיגור` : ""}`)
           .join("<br>")}
       </td></tr>`
    : "";

  const ownersHtml = (c.ownersByRegister ?? []).length
    ? `<tr><td style="padding:16px 0 4px 0; color:#00433c; font-size:14px; font-weight:bold;" align="right">בעלות והנהלה</td></tr>
       <tr><td style="font-size:13px; color:#333333;" align="right">
         ${(c.ownersByRegister ?? []).map((o) => `${escapeHtml(o.ownerName)}${o.sharesPercent ? ` (${o.sharesPercent}%)` : ""}`).join(", ")}
         ${c.managers?.length ? "<br>מנהלים: " + c.managers.map((m) => escapeHtml(m.managerName)).join(", ") : ""}
       </td></tr>`
    : "";

  const assetsHtml = (c.assets ?? []).length
    ? `<tr><td style="padding:16px 0 4px 0; color:#00433c; font-size:14px; font-weight:bold;" align="right">שעבודים</td></tr>
       <tr><td style="font-size:13px; color:#333333;" align="right">
         ${c.assets!.length} שעבודים רשומים${c.assets![0]?.inFavorOf1 ? ` · נושה עיקרי: ${escapeHtml(c.assets![0].inFavorOf1)}` : ""}
       </td></tr>`
    : "";

  const webResearchHtml = buildWebResearchHtml(input.webResearch);

  const deepLink = `${config.appBaseUrl}/admin/leads/${input.leadId}`;

  const bodyHtml = `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" dir="rtl">
      <tr><td style="padding:0 0 8px 0;" align="right">
        <span style="font-size:20px; font-weight:bold; color:${meta.color};">${meta.emoji} ${meta.label}</span>
      </td></tr>
      ${redFlagsHtml}
      ${cacheNoticeHtml}
      <tr><td style="padding:0 0 16px 0; font-size:14px; color:#111111;" align="right">
        מבוקש: <strong>${amountLabel}</strong> &nbsp;|&nbsp; אובליגו מומלץ D&amp;B: <strong>${maxCreditText}</strong>
      </td></tr>
      <tr><td>${coreTableHtml}</td></tr>
      ${suppliersHtml}
      ${ownersHtml}
      ${assetsHtml}
      ${webResearchHtml}
      <tr><td style="padding:20px 0 0 0;" align="right">
        <a href="${deepLink}" style="display:inline-block; background-color:#00433c; color:#e5d9b7; padding:10px 20px; border-radius:4px; text-decoration:none; font-size:14px;">צפייה בליד המלא בממשק</a>
      </td></tr>
    </table>`;

  return { subject, html: emailShell({ title: subject, bodyHtml }) };
}

// Deliberately its own bordered block, visually distinct from the D&B
// sections above — never blended into the D&B risk indicator (client's hard
// rule: web findings are a wholly separate ⚑N signal).
function buildWebResearchHtml(webResearch: WebResearchReportView | null | undefined): string {
  if (!webResearch) return "";

  if (webResearch.status === "failed") {
    return `<tr><td style="padding:16px 0 0 0;" align="right">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f4f4f4; border-radius:4px;">
          <tr><td style="padding:12px 16px;" align="right">
            <strong style="color:#00433c; font-size:14px;">בדיקת רשת (AI)</strong>
            <p style="margin:6px 0 0 0; font-size:13px; color:#666666;">סריקת רשת לא הושלמה</p>
          </td></tr>
        </table>
      </td></tr>`;
  }

  const redFlagsList = webResearch.red_flags.length
    ? `<p style="margin:8px 0 0 0; font-size:13px; color:#a06a00;"><strong>⚑${webResearch.red_flag_count} דגלי רשת:</strong> ${webResearch.red_flags
        .map((f) => escapeHtml(f.description))
        .join("; ")}</p>`
    : "";

  const findingsList = webResearch.notable_findings.length
    ? `<ul style="margin:8px 0 0 0; padding-inline-start:20px; font-size:13px; color:#333333;">
        ${webResearch.notable_findings.map((f) => `<li>${escapeHtml(f.text)}</li>`).join("")}
      </ul>`
    : "";

  return `<tr><td style="padding:16px 0 0 0;" align="right">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f4f4f4; border-radius:4px;">
        <tr><td style="padding:12px 16px;" align="right">
          <strong style="color:#00433c; font-size:14px;">בדיקת רשת (AI)</strong>
          <p style="margin:4px 0 0 0; font-size:11px; color:#999999; font-style:italic;">${WEB_RESEARCH_DISCLAIMER}</p>
          <p style="margin:8px 0 0 0; font-size:13px; color:#333333;">${escapeHtml(webResearch.general_profile ?? "")}</p>
          ${findingsList}
          ${redFlagsList}
        </td></tr>
      </table>
    </td></tr>`;
}

function formatDate(d: Date): string {
  return new Intl.DateTimeFormat("he-IL", { dateStyle: "medium" }).format(d);
}
