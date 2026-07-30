# Toam Finance — Lead Intake & Enrichment System

Lead intake form + D&B enrichment middleware + admin mini-CRM for **Toam Finance** (toam.co.il). Built against the functional spec at the project root (`../אפיון-ופרומפט-מערכת-לידים-תואם.md`) and the developer working method in `../developer-prompt-EN_1.md`. This README is the Phase 5 "how do I run/change this" reference; `../phase0-requirements-checklist.md` tracks what's still blocked on the client/D&B side.

## Architecture

```
[Embed on toam.co.il]  --iframe-->  [This app: intake form]
                                            |
                                            v
                                     POST /api/leads
                                            |
                              persist lead, send emails #1/#4
                                            |
                                    (async, polling-based)
                                            v
                          POST /api/enrichment/process  <-- cron
                                            |
                        D&B lookup (cache-or-call), risk engine,
                              email #2 or #3, retry/backoff
                                            |
                                            v
                              [/admin — mini-CRM, same DB]
```

Everything reads/writes the same Postgres database (`db/schema.sql`) — no separate datastore for the admin interface.

## Local development

```bash
npm install
cp .env.example .env.local   # then fill in / adjust values, see below
npm run dev                   # http://localhost:3000
npm test                      # risk engine unit tests (vitest)
```

You need a Postgres instance. For local dev, the fastest path is Docker:

```bash
docker run -d --name toam_dev_db -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=toam_leads -p 55434:5432 postgres:16-alpine
psql "postgres://postgres:postgres@localhost:55434/toam_leads" -f ../db/schema.sql
```

Then set `DATABASE_URL` in `.env.local` to match. Seed at least one admin user manually (there's no signup flow — see "Users" below for the bcrypt-hash approach used during development).

## Configuration reference

Everything in `.env.example` is annotated inline. Two categories worth calling out specifically:

**Env-var-only** (require a redeploy to change): `DATABASE_URL`, `IP_HASH_SALT`, session timeouts, CAPTCHA/email provider selection and credentials, `DNB_CLIENT_MODE`/credentials, `CRON_SECRET`, `CONSENT_TEXT_VERSION`, `APP_BASE_URL`.

**Admin-editable at runtime, no redeploy** (`system_settings` table, edited via `/admin/settings`): staff notification email recipients, risk thresholds (the score cutoffs for 🟢/🟡), the anti-spam rate limit, and the D&B outage alert threshold. The env vars of the same name (`STAFF_NOTIFICATION_EMAILS`, `RATE_LIMIT_MAX_PER_HOUR`, `DNB_OUTAGE_THRESHOLD_HOURS`) are only the **seed** used until an admin first saves a value from the settings page — see `lib/settings.ts`.

This split matters because the risk thresholds are explicitly *not* finalized yet (`phase0-requirements-checklist.md` item 12, pending underwriter sign-off) — when that sign-off arrives, it's a settings-page edit, not a code change.

## Changing recipients, thresholds, or users

All three are UI-driven, admin-only:

- **Email recipients / risk thresholds / rate limit / outage threshold:** `/admin/settings`
- **Users (create, change role, activate/deactivate):** `/admin/settings/users`. There's no self-serve signup — the first user has to be seeded directly in the DB:

```js
const bcrypt = require("bcryptjs");
bcrypt.hash("temporary-password", 12).then(console.log);
```

```sql
insert into users (email, full_name, password_hash, role)
values ('someone@toam.co.il', 'שם מלא', '<hash from above>', 'admin');
```

Every subsequent user can be created from `/admin/settings/users` once at least one admin exists.

## Database schema

`db/schema.sql` (repo root, one level up) is the single source of truth — executed and round-trip tested against real Postgres, not just written (see inline comments for two real bugs that testing caught: a `GENERATED` column that couldn't use `timestamptz + interval`, and an append-only audit-log guard that `REVOKE` alone didn't actually enforce against a superuser connection). Key tables: `companies` (keyed by ח.פ.), `leads`, `dnb_reports` (30-day cache, keyed per company not per lead), `dnb_call_log` (cost-reconciliation trail — every real D&B attempt, distinct from cache hits), `activity_log` (append-only audit trail, DB-enforced via triggers), `email_log`, `lead_notes`, `lead_statuses` (admin-editable pipeline), `users`/`sessions`, `system_settings`.

## D&B integration status — read before touching `lib/dnb/`

`lib/dnb/client.ts` has two implementations behind the same `DnbClient` interface:

- **`MockDnbClient`** — synthetic data, used for all local dev/testing (`DNB_CLIENT_MODE=mock`). Everything *around* the D&B call — the risk engine, 30-day cache reuse, retry/backoff, the outage alert, both enrichment emails — is built and tested against this and is genuinely verified.
- **`SoapDnbClient`** — the real client, and **it does not work yet**. The endpoint, method name, and "lookup by ח.פ. directly, no Match step" behavior are confirmed from the official "PartCollection V2" spec doc. The actual SOAP envelope (namespace, element nesting, auth mechanism) is an unverified guess, because the companion document with real request/response examples ("PartCollection — General Specification") hasn't been obtained yet — see `phase0-requirements-checklist.md` item 1. `parseResponseEnvelope` deliberately always returns a failure rather than pretending to parse a guessed schema. **Do not flip `DNB_CLIENT_MODE=soap` in anything but a throwaway test until this is fixed against real examples or sandbox access.**

`lib/dnb/riskEngine.ts` is fully real and has 22 unit tests (`npm test`) covering every threshold and red flag from spec §5.3–5.4, including two non-obvious ones: an explicit D&B "can't rate this" (`Rank=NA/NQ/-`) always wins over a decent Score rather than being silently overridden, and a declining score trend (via D&B's own `TrendCode`) floors an otherwise-green result at yellow.

## Enrichment scheduling

`POST /api/enrichment/process` needs to be hit on a schedule (e.g., every 1–2 minutes) once deployed — that's what actually processes the `pending` queue, checks the 30-day cache, retries with backoff, and fires the 2-hour outage alert. It is **not** triggered inside the `/api/leads` handler on purpose (serverless functions can be torn down after the response is sent — see the comment in `lib/dnb/enrichmentService.ts`). It's protected by `CRON_SECRET` (`Authorization: Bearer <secret>`) — **this must be set before going live**, or anyone who finds the URL could trigger repeated paid D&B calls. Wire it to Vercel Cron (or equivalent) once hosting is decided.

## Swapping in real providers

- **Email:** set `EMAIL_PROVIDER=resend` + `RESEND_API_KEY`. Until then, `EMAIL_PROVIDER=console` writes every rendered email to `.email-output/` for inspection — open the `.html` files directly in a browser to check RTL/layout.
- **CAPTCHA:** set `CAPTCHA_PROVIDER=turnstile` + `TURNSTILE_SECRET_KEY` + `NEXT_PUBLIC_TURNSTILE_SITE_KEY`. `CAPTCHA_PROVIDER=none` is a dev-only bypass — never set it in production (there's no separate "prod mode" flag that blocks this; it's a manual discipline point, flagged here deliberately).

## Embed on toam.co.il

Covered in full in `../site-owner-request-list.md` (the Hebrew doc meant for web3d). Summary: paste `<script src="https://<this-app-domain>/api/embed-script"></script>` plus a `<div id="toam-lead-form">` into a WordPress page. That script injects the form in an iframe, relays the `postMessage`-based GTM conversion event into the parent page's real `dataLayer` (the iframe's own `dataLayer` is a different, isolated object — GTM-M744M5N only runs on the parent page), and forwards `utm_*` params from the parent page's URL onto the iframe (the iframe never sees the parent's query string on its own).

## Known gaps for go-live

- **D&B SOAP client** — see above, the one piece that's a deliberate placeholder.
- **Outlook desktop email rendering** — built to the usual conventions (table layout, inline CSS, no `<style>` blocks Outlook strips) but not verified against a real Outlook install or a rendering service (Litmus/Email on Acid) — needs an actual human/mailbox check once a real email account exists, per the spec's explicit requirement to verify with real test sends.
- **Real Turnstile / Resend** — both work through their dev bypass/console modes; neither has been exercised against a live account, since neither account exists yet (Phase 0 blocked items).
- User management, lead deletion (soft), and the settings UI are new as of this phase — solid on the scenarios tested (see project memory / commit history for what was actually run), but haven't had the same volume of adversarial testing as the intake/enrichment paths.
