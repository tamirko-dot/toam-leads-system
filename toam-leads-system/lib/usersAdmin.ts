import { pool } from "./db";
import { hashPassword, type UserRole, type LeadVisibility } from "./auth";

export interface UserRow {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  lead_visibility: LeadVisibility;
  is_active: boolean;
  created_at: Date;
  last_login_at: Date | null;
}

export async function listUsers(): Promise<UserRow[]> {
  const result = await pool.query<UserRow>(
    `select id, email, full_name, role, lead_visibility, is_active, created_at, last_login_at from users order by created_at`
  );
  return result.rows;
}

export async function createUser(input: {
  email: string;
  fullName: string;
  password: string;
  role: UserRole;
  leadVisibility?: LeadVisibility;
}): Promise<void> {
  const passwordHash = await hashPassword(input.password);
  await pool.query(`insert into users (email, full_name, password_hash, role, lead_visibility) values ($1, $2, $3, $4, $5)`, [
    input.email,
    input.fullName,
    passwordHash,
    input.role,
    input.leadVisibility ?? "own",
  ]);
}

export async function setUserActive(userId: string, isActive: boolean): Promise<void> {
  await pool.query(`update users set is_active = $2 where id = $1`, [userId, isActive]);
  if (!isActive) {
    // Deactivating a user should also kill any session they're currently using.
    await pool.query(`delete from sessions where user_id = $1`, [userId]);
  }
}

export async function setUserRole(userId: string, role: UserRole): Promise<void> {
  await pool.query(`update users set role = $2 where id = $1`, [userId, role]);
}

/** Only meaningful when the user's role is 'agent' — see schema comment on users.lead_visibility. */
export async function setUserLeadVisibility(userId: string, leadVisibility: LeadVisibility): Promise<void> {
  await pool.query(`update users set lead_visibility = $2 where id = $1`, [userId, leadVisibility]);
}
