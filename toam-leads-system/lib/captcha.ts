import { config } from "./config";

export async function verifyCaptcha(token: string, ip: string): Promise<boolean> {
  if (config.captchaProvider === "none") {
    // Local-dev-only bypass. Never valid in production — there is deliberately no
    // env value that both means "production" and allows this branch silently;
    // whoever deploys must explicitly set CAPTCHA_PROVIDER=turnstile with a real key.
    console.warn("[captcha] CAPTCHA_PROVIDER=none — skipping verification (dev only)");
    return true;
  }

  if (!config.turnstileSecretKey) {
    console.error("[captcha] TURNSTILE_SECRET_KEY is not set — failing closed");
    return false;
  }

  const body = new URLSearchParams({
    secret: config.turnstileSecretKey,
    response: token,
    remoteip: ip,
  });

  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
    });
    const data = (await res.json()) as { success: boolean };
    return data.success === true;
  } catch (err) {
    console.error("[captcha] Turnstile verification request failed", err);
    return false; // fail closed — a network error should not let spam through
  }
}
