"use client";

import { useState, useTransition } from "react";
import { toggleUserActiveAction, changeUserRoleAction, changeUserLeadVisibilityAction } from "@/app/admin/settings/actions";
import type { UserRole, LeadVisibility } from "@/lib/auth";

export default function UserRow({
  user,
}: {
  user: { id: string; email: string; full_name: string; role: UserRole; lead_visibility: LeadVisibility; is_active: boolean };
}) {
  const [pending, startTransition] = useTransition();
  const [role, setRole] = useState(user.role);

  return (
    <tr className="border-t">
      <td className="p-2">{user.full_name}</td>
      <td className="p-2">{user.email}</td>
      <td className="p-2">
        <select
          value={role}
          disabled={pending}
          onChange={(e) => {
            const newRole = e.target.value as UserRole;
            setRole(newRole);
            startTransition(() => changeUserRoleAction(user.id, newRole));
          }}
          className="border rounded px-1 py-0.5 text-sm"
        >
          <option value="agent">נציג</option>
          <option value="manager">מנהל לקוח</option>
          <option value="ceo">מנכ&quot;ל</option>
          <option value="admin">אדמין</option>
        </select>
      </td>
      <td className="p-2">
        {role === "agent" ? (
          <select
            defaultValue={user.lead_visibility}
            disabled={pending}
            onChange={(e) => startTransition(() => changeUserLeadVisibilityAction(user.id, e.target.value as LeadVisibility))}
            className="border rounded px-1 py-0.5 text-sm"
          >
            <option value="own">רק לידים שלו</option>
            <option value="all">כל הלידים</option>
          </select>
        ) : (
          <span className="text-gray-400 text-sm">כל הלידים</span>
        )}
      </td>
      <td className="p-2">
        <button
          disabled={pending}
          onClick={() => startTransition(() => toggleUserActiveAction(user.id, !user.is_active))}
          className={`text-sm underline ${user.is_active ? "text-red-600" : "text-green-700"}`}
        >
          {user.is_active ? "השבתה" : "הפעלה"}
        </button>
      </td>
    </tr>
  );
}
