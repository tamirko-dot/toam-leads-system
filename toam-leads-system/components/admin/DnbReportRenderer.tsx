import type { DnbComponents } from "@/lib/dnb/types";

const RISK_EMOJI: Record<string, string> = { green: "🟢", yellow: "🟡", red: "🔴", gray: "⚪" };

export default function DnbReportRenderer({
  components,
  riskIndicator,
  redFlags,
  fetchedAt,
  isFromCache,
}: {
  components: DnbComponents;
  riskIndicator: string;
  redFlags: { code: string; description: string }[];
  fetchedAt: Date;
  isFromCache: boolean;
}) {
  return (
    <div dir="rtl" className="space-y-4">
      <div className="flex items-center gap-3">
        <span className="text-2xl">{RISK_EMOJI[riskIndicator] ?? "⚪"}</span>
        <span className="text-sm text-gray-500">
          דוח מיום {new Intl.DateTimeFormat("he-IL", { dateStyle: "medium" }).format(fetchedAt)}
          {isFromCache && " (מהמטמון)"}
        </span>
      </div>

      {redFlags.length > 0 && (
        <div className="bg-red-50 border-r-4 border-red-600 rounded p-3">
          <strong className="text-red-800">דגלים אדומים</strong>
          <ul className="list-disc pe-5 text-red-800 text-sm mt-1">
            {redFlags.map((f, i) => (
              <li key={i}>{f.description}</li>
            ))}
          </ul>
        </div>
      )}

      <Section title="פרטי חברה">
        <Row label="שם" value={components.companyDetails?.name} />
        <Row label="ח.פ." value={components.companyDetails?.regis} />
        <Row label="עיר" value={components.companyDetails?.city} />
        <Row label="תחומי עיסוק" value={components.sic?.map((s) => s.desc).join(", ")} />
      </Section>

      <Section title="דירוג וציון">
        <Row label="דירוג D&B" value={components.rank?.rankDesc ?? components.rank?.rank} />
        <Row label="מגמה" value={components.rank?.trendDesc} />
        <Row label="ציון סקור נוכחי" value={components.scoreCurrent?.companyScore} />
        <Row label="אובליגו מומלץ" value={components.maxCredit ? `${components.maxCredit.maxCreditAmount.toLocaleString("he-IL")} ₪` : undefined} />
      </Section>

      <Section title="מעמד משפטי">
        <Row label="סטטוס" value={components.legalStatusExt?.legalStatusDescription} />
        <Row label="שנת הקמה" value={components.legalStatusExt?.establishYear} />
      </Section>

      <Section title="מוסר תשלומים">
        {(components.suppliersReports ?? []).length === 0 && <p className="text-gray-400 text-sm">אין נתונים</p>}
        {(components.suppliersReports ?? []).map((r, i) => (
          <p key={i} className="text-sm">
            {r.paymentTypeDescription ?? "—"}
            {r.daysArrears ? ` · ${r.daysArrears} ימי פיגור` : ""}
            {r.bouncingChkSum ? ` · צ'קים חוזרים: ${r.bouncingChkSum}` : ""}
          </p>
        ))}
      </Section>

      <Section title="בעלות והנהלה">
        <Row label="בעלי מניות" value={(components.ownersByRegister ?? []).map((o) => `${o.ownerName}${o.sharesPercent ? ` (${o.sharesPercent}%)` : ""}`).join(", ")} />
        <Row label="מנהלים" value={(components.managers ?? []).map((m) => m.managerName).join(", ")} />
      </Section>

      <Section title="שעבודים">
        {(components.assets ?? []).length === 0 && <p className="text-gray-400 text-sm">אין שעבודים רשומים</p>}
        {(components.assets ?? []).map((a, i) => (
          <p key={i} className="text-sm">
            {a.chargeTypeDescription ?? "שעבוד"} {a.inFavorOf1 ? `· נושה: ${a.inFavorOf1}` : ""}
          </p>
        ))}
      </Section>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="text-sm font-bold text-brand-accent mb-1">{title}</h3>
      <div className="bg-gray-50 rounded p-3">{children}</div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string | number | undefined | null }) {
  return (
    <div className="flex text-sm py-1">
      <span className="text-gray-500 w-32 shrink-0">{label}</span>
      <span className="font-medium">{value || "—"}</span>
    </div>
  );
}
