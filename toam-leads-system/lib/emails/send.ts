import { mkdir, writeFile } from "fs/promises";
import path from "path";
import { randomUUID } from "crypto";
import { config } from "../config";

export interface SendResult {
  status: "sent" | "failed";
  providerMessageId?: string;
  errorMessage?: string;
}

export async function sendEmail(opts: { to: string; subject: string; html: string }): Promise<SendResult> {
  if (config.emailProvider === "console") {
    return sendViaConsole(opts);
  }
  return sendViaResend(opts);
}

// Dev-mode "provider": writes the rendered HTML to disk so it can actually be
// opened and eyeballed (RTL rendering, brand colors, layout) without a real
// email account — swap EMAIL_PROVIDER=resend once that account exists.
async function sendViaConsole(opts: { to: string; subject: string; html: string }): Promise<SendResult> {
  const outDir = path.join(process.cwd(), ".email-output");
  await mkdir(outDir, { recursive: true });
  const id = randomUUID();
  const filePath = path.join(outDir, `${Date.now()}-${id}.html`);
  await writeFile(filePath, opts.html, "utf-8");
  console.log(`[email:console] to=${opts.to} subject="${opts.subject}" -> ${filePath}`);
  return { status: "sent", providerMessageId: `console-${id}` };
}

async function sendViaResend(opts: { to: string; subject: string; html: string }): Promise<SendResult> {
  if (!config.resendApiKey) {
    return { status: "failed", errorMessage: "RESEND_API_KEY is not set" };
  }
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.resendApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: config.emailFrom,
        to: [opts.to],
        subject: opts.subject,
        html: opts.html,
      }),
    });
    if (!res.ok) {
      const errText = await res.text();
      return { status: "failed", errorMessage: `Resend API ${res.status}: ${errText}` };
    }
    const data = (await res.json()) as { id: string };
    return { status: "sent", providerMessageId: data.id };
  } catch (err) {
    return { status: "failed", errorMessage: err instanceof Error ? err.message : String(err) };
  }
}
