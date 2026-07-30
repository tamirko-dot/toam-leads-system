import { createHash } from "crypto";
import { config } from "./config";

// Never store raw IPs (spec §8 privacy requirement) — only a salted hash, still
// usable for rate-limiting/duplicate correlation without being personal data at rest.
export function hashIp(ip: string): string {
  return createHash("sha256").update(config.ipHashSalt).update(ip).digest("hex");
}

export function getClientIp(request: Request): string {
  const forwardedFor = request.headers.get("x-forwarded-for");
  if (forwardedFor) return forwardedFor.split(",")[0].trim();
  const realIp = request.headers.get("x-real-ip");
  if (realIp) return realIp;
  return "0.0.0.0";
}
