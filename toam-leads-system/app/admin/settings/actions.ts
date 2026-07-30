"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/authGuard";
import {
  setStaffNotificationEmails,
  setRiskThresholds,
  setRateLimitMaxPerHour,
  setDnbOutageThresholdHours,
  setWebResearchEnabled,
  setWebResearchModel,
} from "@/lib/settings";
import { createUser, setUserActive, setUserRole, setUserLeadVisibility } from "@/lib/usersAdmin";
import type { UserRole, LeadVisibility } from "@/lib/auth";
import { pool } from "@/lib/db";

const VALID_ROLES: readonly UserRole[] = ["admin", "ceo", "manager", "agent"];

async function logSettingsChange(userId: string, metadata: Record<string, unknown>) {
  await pool.query(`insert into activity_log (lead_id, user_id, event_type, metadata) values (null, $1, 'settings_updated', $2)`, [
    userId,
    JSON.stringify(metadata),
  ]);
}

export async function updateNotificationSettings(formData: FormData) {
  const admin = await requireAdmin();
  const emailsRaw = String(formData.get("emails") ?? "");
  const emails = emailsRaw
    .split(",")
    .map((e) => e.trim())
    .filter(Boolean);
  await setStaffNotificationEmails(emails);
  await logSettingsChange(admin.id, { setting: "staff_notification_emails", emails });
  revalidatePath("/admin/settings");
}

export async function updateRiskThresholds(formData: FormData) {
  const admin = await requireAdmin();
  const scoreGreenMin = Number(formData.get("score_green_min"));
  const scoreYellowMin = Number(formData.get("score_yellow_min"));
  await setRiskThresholds({ score_green_min: scoreGreenMin, score_yellow_min: scoreYellowMin });
  await logSettingsChange(admin.id, { setting: "risk_thresholds", score_green_min: scoreGreenMin, score_yellow_min: scoreYellowMin });
  revalidatePath("/admin/settings");
}

export async function updateOperationalSettings(formData: FormData) {
  const admin = await requireAdmin();
  const rateLimitMaxPerHour = Number(formData.get("rate_limit_max_per_hour"));
  const dnbOutageThresholdHours = Number(formData.get("dnb_outage_threshold_hours"));
  await setRateLimitMaxPerHour(rateLimitMaxPerHour);
  await setDnbOutageThresholdHours(dnbOutageThresholdHours);
  await logSettingsChange(admin.id, { setting: "operational", rateLimitMaxPerHour, dnbOutageThresholdHours });
  revalidatePath("/admin/settings");
}

export async function updateWebResearchSettings(formData: FormData) {
  const admin = await requireAdmin();
  const enabled = formData.get("web_research_enabled") === "on";
  const model = String(formData.get("web_research_model") ?? "").trim() || "claude-opus-4-8";
  await setWebResearchEnabled(enabled);
  await setWebResearchModel(model);
  await logSettingsChange(admin.id, { setting: "web_research", enabled, model });
  revalidatePath("/admin/settings");
}

export async function createUserAction(formData: FormData) {
  const admin = await requireAdmin();
  const email = String(formData.get("email") ?? "").trim();
  const fullName = String(formData.get("fullName") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const roleInput = String(formData.get("role") ?? "");
  const role = (VALID_ROLES.includes(roleInput as UserRole) ? roleInput : "agent") as UserRole;
  const leadVisibility = (formData.get("lead_visibility") === "all" ? "all" : "own") as LeadVisibility;

  if (!email || !fullName || password.length < 8) {
    throw new Error("invalid user creation input");
  }
  await createUser({ email, fullName, password, role, leadVisibility });
  await pool.query(`insert into activity_log (lead_id, user_id, event_type, metadata) values (null, $1, $2, $3)`, [
    admin.id,
    "user_created",
    JSON.stringify({ email, role, leadVisibility }),
  ]);
  revalidatePath("/admin/settings/users");
}

export async function toggleUserActiveAction(userId: string, isActive: boolean) {
  const admin = await requireAdmin();
  await setUserActive(userId, isActive);
  await pool.query(`insert into activity_log (lead_id, user_id, event_type, metadata) values (null, $1, $2, $3)`, [
    admin.id,
    "user_updated",
    JSON.stringify({ target_user_id: userId, is_active: isActive }),
  ]);
  revalidatePath("/admin/settings/users");
}

export async function changeUserRoleAction(userId: string, role: UserRole) {
  const admin = await requireAdmin();
  await setUserRole(userId, role);
  await pool.query(`insert into activity_log (lead_id, user_id, event_type, metadata) values (null, $1, $2, $3)`, [
    admin.id,
    "user_updated",
    JSON.stringify({ target_user_id: userId, role }),
  ]);
  revalidatePath("/admin/settings/users");
}

/** Only meaningful for role='agent' — see schema comment on users.lead_visibility. */
export async function changeUserLeadVisibilityAction(userId: string, leadVisibility: LeadVisibility) {
  const admin = await requireAdmin();
  await setUserLeadVisibility(userId, leadVisibility);
  await pool.query(`insert into activity_log (lead_id, user_id, event_type, metadata) values (null, $1, $2, $3)`, [
    admin.id,
    "user_updated",
    JSON.stringify({ target_user_id: userId, leadVisibility }),
  ]);
  revalidatePath("/admin/settings/users");
}
