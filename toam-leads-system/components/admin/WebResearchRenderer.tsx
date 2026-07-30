import type { WebResearchReportView } from "@/lib/leadDetail";

// Always shown regardless of what the model returned — the client's hard
// rule that every web-research result is labeled as automatically collected
// from public sources and unverified is enforced HERE, not left to the
// prompt, so it can never be omitted by model behavior.
const DISCLAIMER = "מידע זה נאסף אוטומטית ממקורות פומביים ברשת ואינו מאומת — לשימוש כחומר רקע בלבד.";

export default function WebResearchRenderer({ report, status }: { report: WebResearchReportView | null; status: string }) {
  if (status === "pending") {
    return <p className="text-sm text-gray-500">סריקת רשת ממתינה לביצוע...</p>;
  }

  if (status === "failed" || !report || report.status === "failed") {
    return <p className="text-sm text-red-600">סריקת רשת לא הושלמה{report?.error_message ? ` (${report.error_message})` : ""}</p>;
  }

  return (
    <div dir="rtl" className="space-y-3">
      <p className="text-xs text-gray-500 italic">{DISCLAIMER}</p>

      {report.red_flag_count > 0 && (
        <div className="bg-orange-50 border-r-4 border-orange-500 rounded p-3">
          <strong className="text-orange-800">⚑{report.red_flag_count} דגלי רשת</strong>
          <ul className="list-disc pe-5 text-orange-800 text-sm mt-1">
            {report.red_flags.map((f, i) => (
              <li key={i}>
                {f.description}
                {f.sourceUrl && (
                  <>
                    {" "}
                    <a href={f.sourceUrl} target="_blank" rel="noopener noreferrer" className="underline">
                      מקור
                    </a>
                  </>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="bg-gray-50 rounded p-3">
        <h3 className="text-sm font-bold text-brand-accent mb-1">פרופיל כללי</h3>
        <p className="text-sm">{report.general_profile || "—"}</p>
      </div>

      {report.notable_findings.length > 0 && (
        <div className="bg-gray-50 rounded p-3">
          <h3 className="text-sm font-bold text-brand-accent mb-1">ממצאים בולטים</h3>
          <ul className="list-disc pe-5 text-sm space-y-1">
            {report.notable_findings.map((f, i) => (
              <li key={i}>
                {f.text}
                {f.sourceUrl && (
                  <>
                    {" "}
                    <a href={f.sourceUrl} target="_blank" rel="noopener noreferrer" className="underline text-brand-accent">
                      מקור
                    </a>
                  </>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
