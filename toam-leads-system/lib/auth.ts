import bcrypt from "bcryptjs";
import { cookies } from "next/headers";
import { pool } from "./db";
import { config } from "./config";

export const SESSION_COOKIE = "toam_session";

export type UserRole = "admin" | "ceo" | "manager" | "agent";
export type LeadVisibility = "own" | "all";

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  leadVisibility: LeadVisibility;
}

/** True for admin/ceo/manager always, and for an agent explicitly granted 'all' visibility. */
export function canSeeAllLeads(user: AuthUser): boolean {
  return user.role !== "agent" || user.leadVisibility === "all";
}

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, 12);
}

export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

export async function createSession(userId: string): Promise<string> {
  const result = await pool.query<{ id: string }>(
    `insert into sessions (user_id, expires_at) values ($1, now() + ($2 || ' hours')::interval) returning id`,
    [userId, config.sessionAbsoluteHours]
  );
  return result.rows[0].id;
}

export async function destroySession(sessionId: string): Promise<void> {
  await pool.query(`delete from sessions where id = $1`, [sessionId]);
}

/**
 * Validates a session against BOTH the absolute expiry and the inactivity
 * window (spec §9.1), and slides last_activity_at forward on every valid
 * check — so a session dies from expires_at only if the user is truly gone
 * for good, or from inactivity if they just walked away.
 */
export async function validateAndTouchSession(sessionId: string): Promise<AuthUser | null> {
  const result = await pool.query<{
    user_id: string;
    email: string;
    full_name: string;
    role: UserRole;
    lead_visibility: LeadVisibility;
    is_active: boolean;
    last_activity_at: Date;
    expires_at: Date;
  }>(
    `select s.user_id, u.email, u.full_name, u.role, u.lead_visibility, u.is_active, s.last_activity_at, s.expires_at
     from sessions s join users u on u.id = s.user_id
     where s.id = $1`,
    [sessionId]
  );
  const row = result.rows[0];
  if (!row || !row.is_active) return null;

  const now = Date.now();
  if (row.expires_at.getTime() < now) {
    await destroySession(sessionId);
    return null;
  }
  const inactiveMinutes = (now - row.last_activity_at.getTime()) / 60000;
  if (inactiveMinutes > config.sessionInactivityMinutes) {
    await destroySession(sessionId);
    return null;
  }

  await pool.query(`update sessions set last_activity_at = now() where id = $1`, [sessionId]);
  return { id: row.user_id, email: row.email, fullName: row.full_name, role: row.role, leadVisibility: row.lead_visibility };
}

/** Reads + validates the session from the current request's cookies. Server-side only. */
export async function getCurrentUser(): Promise<AuthUser | null> {
  const cookieStore = await cookies();
  const sessionId = cookieStore.get(SESSION_COOKIE)?.value;
  if (!sessionId) return null;
  return validateAndTouchSession(sessionId);
}
