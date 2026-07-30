import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { pool } from "@/lib/db";
import { verifyPassword, createSession, SESSION_COOKIE } from "@/lib/auth";
import { config } from "@/lib/config";

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

export async function POST(request: Request) {
  const parsed = loginSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "invalid_input" }, { status: 400 });
  }
  const { email, password } = parsed.data;

  const result = await pool.query<{ id: string; password_hash: string; is_active: boolean }>(
    `select id, password_hash, is_active from users where email = $1`,
    [email]
  );
  const user = result.rows[0];

  // Same generic error for "no such user" and "wrong password" — don't leak
  // which one it was.
  if (!user || !user.is_active || !(await verifyPassword(password, user.password_hash))) {
    return NextResponse.json({ ok: false, error: "invalid_credentials" }, { status: 401 });
  }

  const sessionId = await createSession(user.id);
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE, sessionId, {
    httpOnly: true,
    secure: config.sessionCookieSecure,
    sameSite: "lax",
    path: "/",
    maxAge: config.sessionAbsoluteHours * 3600,
  });

  await pool.query(`update users set last_login_at = now() where id = $1`, [user.id]);
  await pool.query(`insert into activity_log (lead_id, user_id, event_type) values (null, $1, 'login')`, [user.id]);

  return NextResponse.json({ ok: true });
}
