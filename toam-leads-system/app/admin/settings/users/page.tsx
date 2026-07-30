import Link from "next/link";
import { requireAdmin } from "@/lib/authGuard";
import { listUsers } from "@/lib/usersAdmin";
import { createUserAction } from "../actions";
import UserRow from "@/components/admin/UserRow";

export default async function UsersSettingsPage() {
  await requireAdmin();
  const users = await listUsers();

  return (
    <div className="p-6 max-w-2xl space-y-6" dir="rtl">
      <Link href="/admin/settings" className="text-sm text-brand-accent underline">
        ← חזרה להגדרות
      </Link>
      <h1 className="text-lg font-bold text-brand-accent">ניהול משתמשים</h1>

      <div className="bg-white rounded-lg shadow overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-gray-100">
            <tr>
              <th className="p-2 text-right">שם</th>
              <th className="p-2 text-right">אימייל</th>
              <th className="p-2 text-right">תפקיד</th>
              <th className="p-2 text-right">היקף ראייה</th>
              <th className="p-2 text-right">סטטוס</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <UserRow key={u.id} user={u} />
            ))}
          </tbody>
        </table>
      </div>

      <form action={createUserAction} className="bg-white rounded-lg shadow p-4 space-y-2">
        <h2 className="font-bold text-sm">הוספת משתמש</h2>
        <input name="fullName" placeholder="שם מלא" required className="w-full border rounded px-2 py-1 text-sm" />
        <input name="email" type="email" placeholder="אימייל" required className="w-full border rounded px-2 py-1 text-sm" />
        <input name="password" type="password" placeholder="סיסמה זמנית (8 תווים לפחות)" required minLength={8} className="w-full border rounded px-2 py-1 text-sm" />
        <select name="role" className="w-full border rounded px-2 py-1 text-sm">
          <option value="agent">נציג</option>
          <option value="manager">מנהל לקוח</option>
          <option value="ceo">מנכ&quot;ל</option>
          <option value="admin">אדמין</option>
        </select>
        <label className="block text-xs text-gray-500">
          היקף ראייה (רלוונטי רק לתפקיד &quot;נציג&quot; — מנהלים ומנכ&quot;ל תמיד רואים הכל)
          <select name="lead_visibility" className="w-full border rounded px-2 py-1 text-sm mt-1" defaultValue="own">
            <option value="own">רק לידים שלו</option>
            <option value="all">כל הלידים</option>
          </select>
        </label>
        <button type="submit" className="bg-brand-accent text-white text-sm rounded px-3 py-1">
          יצירת משתמש
        </button>
      </form>
    </div>
  );
}
