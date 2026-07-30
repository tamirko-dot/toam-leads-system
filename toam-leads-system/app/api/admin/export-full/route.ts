import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/authGuard";
import { pool } from "@/lib/db";

// Spec §9.5: "full JSON/API export of all data including history" — the
// migration path to a future enterprise CRM without losing information.
// Admin-only (spec §9.1: admins handle full export; agents don't).
export async function GET() {
  const auth = await requireAdminApi();
  if ("error" in auth) return auth.error;
  const { user } = auth;

  const [leads, companies, dnbReports, activityLog, notes, emailLog, users] = await Promise.all([
    pool.query("select * from leads"),
    pool.query("select * from companies"),
    pool.query("select * from dnb_reports"),
    pool.query("select * from activity_log"),
    pool.query("select * from lead_notes"),
    pool.query("select * from email_log"),
    pool.query("select id, email, full_name, role, is_active, created_at, last_login_at from users"), // never export password_hash
  ]);

  await pool.query(`insert into activity_log (lead_id, user_id, event_type, metadata) values (null, $1, 'export', $2)`, [
    user.id,
    JSON.stringify({ type: "full_json_export" }),
  ]);

  return NextResponse.json({
    exported_at: new Date().toISOString(),
    leads: leads.rows,
    companies: companies.rows,
    dnb_reports: dnbReports.rows,
    activity_log: activityLog.rows,
    lead_notes: notes.rows,
    email_log: emailLog.rows,
    users: users.rows,
  });
}
