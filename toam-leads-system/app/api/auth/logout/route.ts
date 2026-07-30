import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { pool } from "@/lib/db";
import { destroySession, getCurrentUser, SESSION_COOKIE } from "@/lib/auth";

export async function POST() {
  const user = await getCurrentUser();
  const cookieStore = await cookies();
  const sessionId = cookieStore.get(SESSION_COOKIE)?.value;

  if (sessionId) await destroySession(sessionId);
  cookieStore.delete(SESSION_COOKIE);

  if (user) {
    await pool.query(`insert into activity_log (lead_id, user_id, event_type) values (null, $1, 'logout')`, [user.id]);
  }

  return NextResponse.json({ ok: true });
}
