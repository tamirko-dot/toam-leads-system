import Link from "next/link";
import { requireAdmin } from "@/lib/authGuard";
import {
  getStaffNotificationEmails,
  getRiskThresholds,
  getRateLimitMaxPerHour,
  getDnbOutageThresholdHours,
  getWebResearchEnabled,
  getWebResearchModel,
} from "@/lib/settings";
import { updateNotificationSettings, updateRiskThresholds, updateOperationalSettings, updateWebResearchSettings } from "./actions";

export default async function SettingsPage() {
  await requireAdmin();

  const [emails, thresholds, rateLimit, outageHours, webResearchEnabled, webResearchModel] = await Promise.all([
    getStaffNotificationEmails(),
    getRiskThresholds(),
    getRateLimitMaxPerHour(),
    getDnbOutageThresholdHours(),
    getWebResearchEnabled(),
    getWebResearchModel(),
  ]);

  return (
    <div className="p-6 max-w-2xl space-y-6" dir="rtl">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-bold text-brand-accent">הגדרות מערכת</h1>
        <Link href="/admin/settings/users" className="text-sm text-brand-accent underline">
          ניהול משתמשים ←
        </Link>
      </div>

      <form action={updateNotificationSettings} className="bg-white rounded-lg shadow p-4 space-y-2">
        <h2 className="font-bold text-sm">נמעני מיילים (התראות לנציגי תואם)</h2>
        <p className="text-xs text-gray-500">כתובות מופרדות בפסיקים</p>
        <input name="emails" defaultValue={emails.join(", ")} className="w-full border rounded px-2 py-1 text-sm" />
        <button type="submit" className="bg-brand-accent text-white text-sm rounded px-3 py-1">
          שמירה
        </button>
      </form>

      <form action={updateRiskThresholds} className="bg-white rounded-lg shadow p-4 space-y-2">
        <h2 className="font-bold text-sm">ספי סיכון (חתמים — ראו phase0-requirements-checklist.md)</h2>
        <label className="block text-sm">
          ציון מינימלי ל-🟢 (סיכון נמוך)
          <input
            type="number"
            name="score_green_min"
            defaultValue={thresholds.score_green_min}
            className="border rounded px-2 py-1 text-sm w-24 ms-2"
          />
        </label>
        <label className="block text-sm">
          ציון מינימלי ל-🟡 (סיכון בינוני)
          <input
            type="number"
            name="score_yellow_min"
            defaultValue={thresholds.score_yellow_min}
            className="border rounded px-2 py-1 text-sm w-24 ms-2"
          />
        </label>
        <button type="submit" className="bg-brand-accent text-white text-sm rounded px-3 py-1">
          שמירה
        </button>
      </form>

      <form action={updateOperationalSettings} className="bg-white rounded-lg shadow p-4 space-y-2">
        <h2 className="font-bold text-sm">הגדרות תפעוליות</h2>
        <label className="block text-sm">
          מקסימום שליחות טופס לשעה (אנטי-ספאם)
          <input
            type="number"
            name="rate_limit_max_per_hour"
            defaultValue={rateLimit}
            className="border rounded px-2 py-1 text-sm w-24 ms-2"
          />
        </label>
        <label className="block text-sm">
          שעות עד להתראת תקלת D&amp;B מרוכזת
          <input
            type="number"
            name="dnb_outage_threshold_hours"
            defaultValue={outageHours}
            className="border rounded px-2 py-1 text-sm w-24 ms-2"
          />
        </label>
        <button type="submit" className="bg-brand-accent text-white text-sm rounded px-3 py-1">
          שמירה
        </button>
      </form>

      <form action={updateWebResearchSettings} className="bg-white rounded-lg shadow p-4 space-y-2">
        <h2 className="font-bold text-sm">בדיקת רשת (AI) — Phase 3</h2>
        <p className="text-xs text-gray-500">
          תוצאות נאספות אוטומטית ממקורות פומביים ואינן משפיעות על דירוג הסיכון של D&amp;B. דורש אישור תקציב/מכסת קריאות ל-API.
        </p>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="web_research_enabled" defaultChecked={webResearchEnabled} />
          הפעל בדיקת רשת אוטומטית ללידים חדשים
        </label>
        <label className="block text-sm">
          מודל
          <input type="text" name="web_research_model" defaultValue={webResearchModel} className="border rounded px-2 py-1 text-sm w-56 ms-2" />
        </label>
        <button type="submit" className="bg-brand-accent text-white text-sm rounded px-3 py-1">
          שמירה
        </button>
      </form>
    </div>
  );
}
