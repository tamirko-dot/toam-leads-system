import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/authGuard";
import { canSeeAllLeads } from "@/lib/auth";
import {
  getLeadDetail,
  getDnbReport,
  getWebResearchReport,
  getPreviousLeadsForCompany,
  getLeadCompanyId,
  getNotes,
  getActivityLog,
  logReportViewed,
} from "@/lib/leadDetail";
import { listStatuses, listAgents } from "@/lib/leadsQuery";
import { businessSectorLabels, financingTypeLabels, annualRevenueRangeLabels, label, formatILS } from "@/lib/labels";
import DnbReportRenderer from "@/components/admin/DnbReportRenderer";
import WebResearchRenderer from "@/components/admin/WebResearchRenderer";
import {
  StatusChangeForm,
  NoteForm,
  AgentAssignSelect,
  RefreshReportButton,
  ResendEmailButton,
  DeleteLeadButton,
  RestoreLeadButton,
} from "@/components/admin/LeadActions";

export default async function LeadDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;

  const lead = await getLeadDetail(id);
  if (!lead) notFound();

  // Enforced here too, not just filtered out of the list query — an
  // own-visibility agent must not be able to view another agent's lead by
  // navigating directly to its URL. notFound() rather than a 403 message so
  // an unauthorized agent can't even distinguish "doesn't exist" from
  // "exists but isn't yours".
  if (!canSeeAllLeads(user) && lead.assigned_agent_id !== user.id) notFound();

  const companyId = await getLeadCompanyId(id);
  const [dnbReport, webResearchReport, previousLeads, notes, activity, statuses, agents] = await Promise.all([
    lead.dnb_report_id ? getDnbReport(lead.dnb_report_id) : null,
    lead.web_research_report_id ? getWebResearchReport(lead.web_research_report_id) : null,
    companyId ? getPreviousLeadsForCompany(id, companyId) : [],
    getNotes(id),
    getActivityLog(id),
    listStatuses(),
    listAgents(),
  ]);

  // Spec: "every VIEW of a D&B report is logged" — fires on every page load
  // that renders a report, deliberately not deduplicated (compliance logging).
  if (dnbReport) {
    await logReportViewed(id, user.id, dnbReport.id);
  }

  return (
    <div className="p-6 grid grid-cols-1 lg:grid-cols-3 gap-6" dir="rtl">
      <div className="lg:col-span-2 space-y-6">
        <div>
          <div className="flex items-center justify-between">
            <Link href="/admin" className="text-sm text-brand-accent underline">
              ← חזרה לטבלת פניות
            </Link>
            {user.role === "admin" && (lead.deleted_at ? <RestoreLeadButton leadId={id} /> : <DeleteLeadButton leadId={id} />)}
          </div>
          <h1 className="text-xl font-bold text-brand-accent mt-2">{lead.company_name}</h1>
          <p className="text-sm text-gray-500">
            ח.פ. {lead.registration_number} · התקבל {new Intl.DateTimeFormat("he-IL", { dateStyle: "medium", timeStyle: "short" }).format(lead.created_at)}
          </p>
          {lead.deleted_at && (
            <p className="text-sm bg-gray-200 text-gray-700 p-2 mt-2 rounded">
              ליד זה נמחק בתאריך {new Intl.DateTimeFormat("he-IL", { dateStyle: "medium" }).format(lead.deleted_at)}
            </p>
          )}
          {lead.is_repeat_inquiry && previousLeads.length > 0 && (
            <p className="text-sm bg-yellow-50 border-r-4 border-yellow-500 p-2 mt-2">
              פנייה חוזרת — {previousLeads.length} פניות קודמות לחברה זו:{" "}
              {previousLeads.map((p) => (
                <Link key={p.id} href={`/admin/leads/${p.id}`} className="underline mx-1">
                  {new Intl.DateTimeFormat("he-IL", { dateStyle: "short" }).format(p.created_at)} ({p.status_label})
                </Link>
              ))}
            </p>
          )}
          {lead.is_possible_duplicate && (
            <p className="text-sm bg-red-50 border-r-4 border-red-500 p-2 mt-2">חשד להגשה כפולה — לבדיקת הנציג</p>
          )}
        </div>

        <section className="bg-white rounded-lg shadow p-4">
          <h2 className="font-bold text-brand-accent mb-2">פרטי הפנייה</h2>
          <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
            <Field label="איש קשר" value={lead.contact_full_name} />
            <Field label="טלפון" value={lead.contact_phone} />
            <Field label="אימייל" value={lead.contact_email} />
            <Field label="תפקיד" value={lead.contact_role} />
            <Field label="תחום" value={label(businessSectorLabels, lead.business_sector)} />
            <Field label="מחזור מוצהר" value={label(annualRevenueRangeLabels, lead.annual_revenue_range)} />
            <Field label="סוג מימון" value={label(financingTypeLabels, lead.financing_type)} />
            <Field label="סכום מבוקש" value={formatILS(lead.requested_amount)} />
            <Field label="מטרת האשראי" value={lead.financing_purpose} />
            <Field label="מקור (UTM)" value={Object.entries(lead.utm ?? {}).map(([k, v]) => `${k}=${v}`).join(", ") || "—"} />
          </div>
        </section>

        <section className="bg-white rounded-lg shadow p-4">
          <div className="flex items-center justify-between mb-2">
            <h2 className="font-bold text-brand-accent">דוח D&amp;B</h2>
            <div className="flex gap-2">
              <RefreshReportButton leadId={id} />
              <ResendEmailButton leadId={id} />
            </div>
          </div>
          {lead.enrichment_status === "pending" && <p className="text-sm text-gray-500">ממתין להעשרה...</p>}
          {lead.enrichment_status === "manual_review" && <p className="text-sm text-red-600">העשרה נכשלה — נדרשת בדיקה ידנית</p>}
          {dnbReport && (
            <DnbReportRenderer
              components={dnbReport.components}
              riskIndicator={dnbReport.risk_indicator}
              redFlags={lead.risk_red_flags}
              fetchedAt={dnbReport.fetched_at}
              // A report fetched before THIS lead was even created can only be
              // a reused cache hit — updated_at isn't reliable here since it's
              // touched by unrelated edits (status changes, agent assignment).
              isFromCache={dnbReport.fetched_at.getTime() < lead.created_at.getTime()}
            />
          )}
        </section>

        {/* Deliberately its own section, never merged into the D&B card
            above — the client's hard rule is that web-research findings are
            a wholly separate signal from the D&B risk indicator. */}
        <section className="bg-white rounded-lg shadow p-4">
          <h2 className="font-bold text-brand-accent mb-2">בדיקת רשת (AI)</h2>
          <WebResearchRenderer report={webResearchReport} status={lead.web_research_status} />
        </section>

        <section className="bg-white rounded-lg shadow p-4">
          <h2 className="font-bold text-brand-accent mb-2">הערות</h2>
          <NoteForm leadId={id} />
          <ul className="mt-3 space-y-2">
            {notes.map((n) => (
              <li key={n.id} className="text-sm border-t pt-2">
                <span className="text-gray-500">
                  {n.author_name} · {new Intl.DateTimeFormat("he-IL", { dateStyle: "short", timeStyle: "short" }).format(n.created_at)}
                </span>
                <p>{n.note_text}</p>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <div className="space-y-6">
        <section className="bg-white rounded-lg shadow p-4">
          <h2 className="font-bold text-brand-accent mb-2">סטטוס וטיפול</h2>
          <div className="mb-3">
            <span className="text-sm text-gray-500 block mb-1">נציג מטפל</span>
            <AgentAssignSelect leadId={id} currentAgentId={lead.assigned_agent_id} agents={agents} />
          </div>
          <StatusChangeForm leadId={id} currentStatusId={lead.status_id} statuses={statuses} />
        </section>

        <section className="bg-white rounded-lg shadow p-4">
          <h2 className="font-bold text-brand-accent mb-2">יומן פעילות</h2>
          <ul className="space-y-2 text-xs max-h-96 overflow-y-auto">
            {activity.map((a) => (
              <li key={a.id} className="border-t pt-2">
                <span className="text-gray-500">
                  {new Intl.DateTimeFormat("he-IL", { dateStyle: "short", timeStyle: "short" }).format(a.created_at)}
                  {a.user_name ? ` · ${a.user_name}` : " · מערכת"}
                </span>
                <p>{describeActivity(a)}</p>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}

function Field({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div>
      <span className="text-gray-500">{label}: </span>
      <span className="font-medium">{value || "—"}</span>
    </div>
  );
}

function describeActivity(a: {
  event_type: string;
  note: string | null;
  metadata: Record<string, unknown>;
  from_status_label: string | null;
  to_status_label: string | null;
}): string {
  switch (a.event_type) {
    case "lead_created":
      return "הפנייה נקלטה";
    case "email_sent":
      return `נשלח מייל (${String(a.metadata?.email_type ?? "")})`;
    case "email_send_failed":
      return `שליחת מייל נכשלה (${String(a.metadata?.email_type ?? "")})`;
    case "enrichment_success":
      return "העשרת D&B הושלמה בהצלחה";
    case "enrichment_failed":
      return "העשרת D&B נכשלה";
    case "enrichment_queued":
      return `ניסיון חוזר בעוד ${String(a.metadata?.retry_in_minutes ?? "")} דקות`;
    case "status_changed":
      return `סטטוס שונה מ-${a.from_status_label ?? "—"} ל-${a.to_status_label ?? "—"}${a.note ? `: ${a.note}` : ""}`;
    case "note_added":
      return `הערה נוספה: ${a.note ?? ""}`;
    case "agent_assigned":
      return "שיוך נציג עודכן";
    case "report_viewed":
      return "דוח D&B נצפה";
    case "report_refreshed":
      return "דוח D&B רוענן";
    case "web_research_completed":
      return "בדיקת רשת (AI) הושלמה";
    case "web_research_failed":
      return "בדיקת רשת (AI) נכשלה";
    case "export":
      return "ייצוא נתונים";
    case "login":
      return "התחברות";
    case "logout":
      return "התנתקות";
    default:
      return a.event_type;
  }
}
