import Link from "next/link";
import { requireUser } from "@/lib/authGuard";
import { canSeeAllLeads } from "@/lib/auth";
import { queryLeads, countNewLeads, listStatuses, listAgents, type LeadsListFilters } from "@/lib/leadsQuery";
import { businessSectorLabels, financingTypeLabels, label, formatILS } from "@/lib/labels";

// Forced explicitly since this page always reads live session/DB state and
// must never be treated as a static route. Note: this alone did NOT fix the
// stale-list-after-delete bug (see DeleteLeadButton in LeadActions.tsx for
// what actually did — a Router Cache race, not static-page caching).
export const dynamic = "force-dynamic";

const RISK_EMOJI: Record<string, string> = { green: "🟢", yellow: "🟡", red: "🔴", gray: "⚪" };

function buildQueryString(params: Record<string, string | undefined>): string {
  const usp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) usp.set(k, v);
  return usp.toString();
}

export default async function AdminLeadsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const user = await requireUser();
  const sp = await searchParams;
  const asStr = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const visibilityRestriction = canSeeAllLeads(user) ? undefined : user.id;

  const filters: LeadsListFilters = {
    q: asStr(sp.q),
    statusKey: asStr(sp.status),
    sector: asStr(sp.sector),
    agentId: asStr(sp.agent),
    risk: asStr(sp.risk),
    dateFrom: asStr(sp.from),
    dateTo: asStr(sp.to),
    amountMin: asStr(sp.amountMin) ? Number(asStr(sp.amountMin)) : undefined,
    amountMax: asStr(sp.amountMax) ? Number(asStr(sp.amountMax)) : undefined,
    sortBy: (asStr(sp.sort) as LeadsListFilters["sortBy"]) ?? "created_at",
    sortDir: (asStr(sp.dir) as "asc" | "desc") ?? "desc",
    page: Number(asStr(sp.page) ?? "1"),
    restrictToAssignedAgentId: visibilityRestriction,
  };

  const [{ rows, total }, newLeadsCount, statuses, agents] = await Promise.all([
    queryLeads(filters),
    countNewLeads(visibilityRestriction),
    listStatuses(),
    listAgents(),
  ]);

  const currentQuery = { ...sp } as Record<string, string>;
  function sortLink(column: string): string {
    const dir = filters.sortBy === column && filters.sortDir === "desc" ? "asc" : "desc";
    return `/admin?${buildQueryString({ ...currentQuery, sort: column, dir })}`;
  }

  return (
    <div className="p-6" dir="rtl">
      <div className="flex items-center gap-3 mb-4">
        <h1 className="text-lg font-bold text-brand-accent">טבלת פניות</h1>
        {newLeadsCount > 0 && (
          <span className="bg-red-100 text-red-700 text-xs font-bold px-2 py-1 rounded-full">
            {newLeadsCount} פניות חדשות
          </span>
        )}
        <span className="text-sm text-gray-500">({total} סה&quot;כ)</span>
        <Link href={`/api/admin/leads-export?${buildQueryString(currentQuery)}`} className="ms-auto text-sm text-brand-accent underline">
          ייצוא לאקסל/CSV (לפי הסינון הנוכחי)
        </Link>
      </div>

      <form method="get" className="flex flex-wrap gap-2 mb-4 text-sm">
        <input name="q" defaultValue={filters.q} placeholder="חיפוש חופשי (חברה / ח.פ. / איש קשר / טלפון)" className="border rounded px-2 py-1 w-64" />
        <select name="status" defaultValue={filters.statusKey} className="border rounded px-2 py-1">
          <option value="">כל הסטטוסים</option>
          {statuses.map((s) => (
            <option key={s.id} value={s.key}>
              {s.label_he}
            </option>
          ))}
        </select>
        <select name="sector" defaultValue={filters.sector} className="border rounded px-2 py-1">
          <option value="">כל התחומים</option>
          {Object.entries(businessSectorLabels).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        {visibilityRestriction === undefined && (
          <select name="agent" defaultValue={filters.agentId} className="border rounded px-2 py-1">
            <option value="">כל הנציגים</option>
            {agents.map((a) => (
              <option key={a.id} value={a.id}>
                {a.full_name}
              </option>
            ))}
          </select>
        )}
        <select name="risk" defaultValue={filters.risk} className="border rounded px-2 py-1">
          <option value="">כל רמות הסיכון</option>
          <option value="green">🟢 נמוך</option>
          <option value="yellow">🟡 בינוני</option>
          <option value="red">🔴 גבוה</option>
          <option value="gray">⚪ לא ניתן לדרג</option>
        </select>
        <input type="date" name="from" defaultValue={filters.dateFrom} className="border rounded px-2 py-1" />
        <input type="date" name="to" defaultValue={filters.dateTo} className="border rounded px-2 py-1" />
        <input
          type="number"
          name="amountMin"
          placeholder="סכום מינימלי ₪"
          defaultValue={filters.amountMin}
          className="border rounded px-2 py-1 w-32"
        />
        <input
          type="number"
          name="amountMax"
          placeholder="סכום מקסימלי ₪"
          defaultValue={filters.amountMax}
          className="border rounded px-2 py-1 w-32"
        />
        <button type="submit" className="bg-brand-accent text-white rounded px-4 py-1">
          סינון
        </button>
      </form>

      <div className="bg-white rounded-lg shadow overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-gray-100 text-gray-600">
            <tr>
              <Th href={sortLink("created_at")}>תאריך קבלה</Th>
              <Th href={sortLink("company_name")}>שם חברה</Th>
              <th className="p-2 text-right">ח.פ.</th>
              <th className="p-2 text-right">איש קשר</th>
              <th className="p-2 text-right">תחום</th>
              <th className="p-2 text-right">סוג מימון</th>
              <Th href={sortLink("requested_amount")}>סכום מבוקש</Th>
              <th className="p-2 text-right">סיכון D&amp;B</th>
              <th className="p-2 text-right">סטטוס</th>
              <th className="p-2 text-right">נציג</th>
              <Th href={sortLink("updated_at")}>עדכון אחרון</Th>
            </tr>
          </thead>
          <tbody>
            {rows.map((lead) => (
              <tr
                key={lead.id}
                className={`border-t hover:bg-gray-50 ${lead.status_key === "new" ? "bg-yellow-50 font-medium" : ""}`}
              >
                <td className="p-2">{new Intl.DateTimeFormat("he-IL", { dateStyle: "short" }).format(lead.created_at)}</td>
                <td className="p-2">
                  <Link href={`/admin/leads/${lead.id}`} className="text-brand-accent underline">
                    {lead.company_name}
                  </Link>
                </td>
                <td className="p-2">{lead.registration_number}</td>
                <td className="p-2">
                  {lead.contact_full_name}
                  <br />
                  <span className="text-gray-500">{lead.contact_phone}</span>
                </td>
                <td className="p-2">{label(businessSectorLabels, lead.business_sector)}</td>
                <td className="p-2">{label(financingTypeLabels, lead.financing_type)}</td>
                <td className="p-2">{formatILS(lead.requested_amount)}</td>
                <td className="p-2 text-lg">
                  {lead.enrichment_status === "success" && lead.risk_indicator ? RISK_EMOJI[lead.risk_indicator] : "—"}
                </td>
                <td className="p-2">{lead.status_label}</td>
                <td className="p-2">{lead.assigned_agent_name ?? "—"}</td>
                <td className="p-2">{new Intl.DateTimeFormat("he-IL", { dateStyle: "short" }).format(lead.updated_at)}</td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={11} className="p-6 text-center text-gray-400">
                  לא נמצאו פניות
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Th({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <th className="p-2 text-right">
      <Link href={href} className="hover:underline">
        {children}
      </Link>
    </th>
  );
}
