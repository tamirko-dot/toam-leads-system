function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

export const config = {
  databaseUrl: requireEnv("DATABASE_URL"),
  ipHashSalt: requireEnv("IP_HASH_SALT"),

  rateLimitMaxPerHour: Number(process.env.RATE_LIMIT_MAX_PER_HOUR ?? "5"),

  captchaProvider: (process.env.CAPTCHA_PROVIDER ?? "turnstile") as "turnstile" | "none",
  turnstileSecretKey: process.env.TURNSTILE_SECRET_KEY ?? "",

  emailProvider: (process.env.EMAIL_PROVIDER ?? "console") as "console" | "resend",
  resendApiKey: process.env.RESEND_API_KEY ?? "",
  emailFrom: process.env.EMAIL_FROM ?? "no-reply@toam.co.il",

  // Comma-separated list; routing by business sector is not wired up yet (Phase 0 blocked item —
  // pending client confirmation on whether sectors route to different recipients).
  staffNotificationEmails: (process.env.STAFF_NOTIFICATION_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim())
    .filter(Boolean),

  consentTextVersion: requireEnv("CONSENT_TEXT_VERSION"),
  gtmId: process.env.NEXT_PUBLIC_GTM_ID ?? "GTM-M744M5N",

  // Admin interface doesn't exist yet (Phase 4) — placeholder so email #2's
  // deep link is structurally correct today and just needs a real domain later.
  appBaseUrl: process.env.APP_BASE_URL ?? "http://localhost:3000",

  // Spec §7: after this many consecutive hours of D&B being unreachable,
  // send one consolidated admin alert instead of a per-lead failure email.
  dnbOutageThresholdHours: Number(process.env.DNB_OUTAGE_THRESHOLD_HOURS ?? "2"),

  // "soap" is the real (currently unverified/non-functional — see client.ts)
  // client; "mock" is for local dev/testing only. Defaults to "soap" so
  // nothing accidentally ships pretending to be a real integration.
  dnbClientMode: (process.env.DNB_CLIENT_MODE ?? "soap") as "soap" | "mock",
  dnbUsername: process.env.DNB_USERNAME ?? "",
  dnbPassword: process.env.DNB_PASSWORD ?? "",
  // Only read when dnbClientMode === "mock" — lets test scenarios force success/failure/not_found/timeout.
  dnbMockBehavior: (process.env.DNB_MOCK_BEHAVIOR ?? "success") as "success" | "not_found" | "failed" | "timeout",

  // Shared secret for the enrichment poller endpoint (spec §7's retry/queue
  // design assumes a scheduled caller, e.g. Vercel Cron) — without this, an
  // unauthenticated actor could repeatedly trigger paid D&B calls once real
  // credentials exist. Required in production; left optional in dev so local
  // curl testing doesn't need a token.
  cronSecret: process.env.CRON_SECRET ?? "",

  // Spec §9.1: auto-logout after inactivity. Absolute cap is a backstop even
  // if activity never stops (a shared/forgotten browser session).
  sessionInactivityMinutes: Number(process.env.SESSION_INACTIVITY_MINUTES ?? "30"),
  sessionAbsoluteHours: Number(process.env.SESSION_ABSOLUTE_HOURS ?? "12"),
  sessionCookieSecure: process.env.NODE_ENV === "production",

  // AI web-research agent (client scope update v2.0, 2026-07-23) — parallel
  // to, and independent of, D&B enrichment. "mock" is for local dev/testing
  // only (see lib/webResearch/client.ts MockWebResearchClient); "claude" is
  // the real client. Whether it actually RUNS at all is a separate on/off
  // toggle in system_settings (getWebResearchEnabled) — the client's own
  // prerequisites list flags LLM API credentials/budget as still pending, so
  // this must stay off until an admin explicitly turns it on, even once a key
  // is present here.
  anthropicApiKey: process.env.ANTHROPIC_API_KEY ?? "",
  webResearchClientMode: (process.env.WEB_RESEARCH_CLIENT_MODE ?? "claude") as "claude" | "mock",
  // Only read when webResearchClientMode === "mock" — forces the mock
  // client's behavior for testing specific scenarios.
  webResearchMockBehavior: (process.env.WEB_RESEARCH_MOCK_BEHAVIOR ?? "success") as "success" | "failed",
};
