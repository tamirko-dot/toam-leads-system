# Phase 0 — Requirements & Prerequisites Checklist
**Project:** Toam Finance — Lead Intake & Enrichment System | **Date verified:** 2026-07-22

---

## A. Credentials & Third-Party Access

| Item | Status | Evidence / Notes |
|---|---|---|
| D&B Israel service credentials (username/password or cert) | ⛔ Blocked | Not in hand. Required before any SOAP call can be tested. |
| D&B test/sandbox environment access | ⛔ Blocked | No sandbox endpoint/credentials received yet. |
| D&B companion doc "PartCollection — General Specification" (request/response examples) | ⛔ Blocked | Per spec §11 item 1, only the field spec (Appendix A) has been received — the companion doc with actual request/response XML examples has not. |
| D&B field spec "PartCollection V2" (Appendix A) | ✅ Verified | File present in project folder: `PartCollection - (V2)איפיון רכיבי מידע.docx` (128KB docx, confirmed readable). This is the 15-component mapping basis for §5.2. |
| D&B pricing model confirmation (per-call vs. per-component) | ⛔ Blocked | Spec §11 item 1 flags this open — affects whether the 15-component set is cost-optimal. |
| Transactional email service account (SendGrid/SES/Resend) | ⛔ Blocked | No account/API key provided. Needed for SPF/DKIM setup on toam.co.il domain. |
| Hosting accounts (Vercel + Supabase, or equivalent) | ⛔ Blocked | No accounts/access provided. Decision: client-owned accounts (recommended, avoids handover friction) vs. developer-owned. |
| DNS access path for SPF/DKIM (and optional subdomain e.g. `apply.toam.co.il`) | ⛔ Blocked | Unknown who holds DNS for toam.co.il — open question per spec §10.4 item 3. Client to confirm (may be web3d or a separate registrar/DNS provider). |

## B. Client-Provided Inputs

| Item | Status | Evidence / Notes |
|---|---|---|
| Staff notification recipient email(s) + routing rules by sector | ⛔ Blocked | Spec §11 item 2 — open. |
| Admin-interface user list + roles (admin/agent) | ⛔ Blocked | Spec §11 item 3 — open. |
| Final legal consent text for the form | ⛔ Blocked | Draft disclosure text exists in spec §3 pending legal counsel sign-off (spec §11 item 7). |
| Underwriters' sign-off on risk-indicator thresholds & red flags (§5.3–5.4) | ⛔ Blocked | Proposal is fully specified but explicitly marked "for underwriter approval" (spec §11 item 6). Implemented as configuration either way, so this does not block build — only the shipped defaults. |
| Brand assets (logo, colors, fonts) | ✅ Verified — extracted directly from the live site | See detail below. No client action needed. |

**Brand extraction detail (live-pulled from https://toam.co.il on 2026-07-22, per spec §10.3 — no special access required):**
- Stack confirmed: WordPress, **Astra theme + Astra child theme**, **Elementor** builder, **WP Rocket** caching/lazy-load.
- CSS custom properties: `--color--main: #d3af5c` (gold), `--color--accent: #00433c` (dark green/teal), `--color--text: #00433c`.
- Secondary/background tone in frequent use: `#e5d9b7` (cream/beige).
- Font: custom Hebrew webfont **"afek"** (weights 400/500, woff2+woff, served from `/wp-content/themes/astra-child/font/`), fallback `sans-serif`; body base size 17px.
- Logo: `https://toam.co.il/wp-content/uploads/2024/11/logo.png`
- **GTM-M744M5N confirmed live and firing** in page `<head>` — matches spec exactly, no discrepancy.

## C. Site-Owner Actions (consolidated list — client delivers to web3d)

Compiled per spec §10.4, pending final embed-vs-native decision (§10.2):

1. Paste a one-time embed snippet (script/iframe) into a designated WordPress page (or the existing "צור קשר" page).
2. Add/update navigation links or buttons pointing to the form page.
3. DNS records for SPF/DKIM on the sending domain, and — if a form subdomain (e.g. `apply.toam.co.il`) is used — its DNS entry. **Who holds DNS is unconfirmed (item A above) — must be resolved before this line can be finalized.**
4. Confirm no conflict with the existing GTM container (GTM-M744M5N) and enable receiving a custom "form_submit" conversion event from the embedded form.

This list is not yet final — it depends on the DNS-holder answer and the embed-vs-native decision — but is ready to compile and hand to the client as soon as those two points close.

## D. Development Environment & Tooling

| Item | Status | Evidence |
|---|---|---|
| Node.js + npm installed | ✅ Verified | `node v24.14.1`, `npm 11.11.0` confirmed on dev machine. Will pin to latest Node LTS for production deploy target. |
| Git | ✅ Verified | `git 2.53.0` confirmed. |
| SOAP/XML client library selected | 🔧 To install at Phase 1 start | Plan: `soap` (Node) or `strong-soap`, given Node/Next.js stack recommendation below. Trivial once stack is confirmed — not blocking. |
| Database provisioned (dev + prod) | ⛔ Blocked | Depends on hosting-account decision (item A). Schema design can proceed in parallel without a live instance. |
| Email templating w/ RTL support, verified by real render | 🔧 Planned | Table-based HTML + inline CSS approach per spec §6; will build and test-send (incl. Outlook desktop) once an email provider account exists — currently blocked on that account (item A). |
| Secrets management | 🔧 Planned | Environment variables via hosting platform's secret store — no blocker, standard practice. |
| CAPTCHA provider keys (Turnstile/reCAPTCHA v3), dev + prod | ⛔ Blocked | Needs a decision on which account should own the production site key (client's Cloudflare/Google account recommended, to avoid handover friction) — dev keys can be created immediately once that's decided. |

---

## Blocked Items List — for the Client

**D&B (highest priority — this gates all of Component 2):**
1. D&B Israel API credentials (username/password or certificate).
2. D&B sandbox/test environment access.
3. The companion document "PartCollection — General Specification" (request/response XML examples) — referenced in the spec but not yet supplied.
4. Confirmation of D&B pricing model (per-call vs. per-component) — affects whether to trim the 15-component set further.

**Accounts & access:**
5. Decision + account creation: hosting (Vercel + Supabase or equivalent) — recommend client-owned for clean handover.
6. Transactional email service account (SendGrid/SES/Resend) with production sending limits.
7. Who holds DNS for toam.co.il? Needed to plan SPF/DKIM (and optional form subdomain).
8. Decision on CAPTCHA key ownership (Cloudflare Turnstile recommended) — client account preferred.

**Content & decisions:**
9. Staff notification recipient email(s) — and whether routing should differ by business sector (import/real-estate/etc.).
10. List of admin-interface users and their roles (admin vs. agent).
11. Final legal consent/disclosure text from legal counsel (draft already in spec §3, needs sign-off).
12. Underwriters' sign-off on the risk-indicator thresholds and red flags (spec §5.3–5.4) — non-blocking for build (shipped as configuration) but required before go-live.
13. Embed vs. native-WordPress decision for the form (spec §10.2) — developer recommends **embed** (Alternative B); needs client confirmation before the site-owner request list (Section C above) is finalized and sent.
14. Form placement: new dedicated page, replace existing "צור קשר," or a campaign landing page?

15. **"afek" custom Hebrew webfont files + license confirmation for self-hosting.** Discovered 2026-07-22 while building the embed: the live font file (`https://toam.co.il/.../afek-regular-aaa.woff2`) has no `Access-Control-Allow-Origin` header, so browsers will block it from loading cross-origin once the form is served from our own domain in an iframe. We need the actual `.woff2`/`.woff` files (both weights) plus confirmation the font's license permits self-hosting on our infrastructure — it may be a licensed font web3d purchased, not a free one. **Interim:** the embed will render with a close, free Hebrew webfont (Heebo) until this resolves, so it isn't currently blocking Phase 2 development — only pixel-perfect font matching.

**Not blocking, resolved without client action:**
- Brand assets — colors, layout structure, and logo extracted directly from the live site.
- GTM container ID — confirmed live and matching spec.

---

## Phased Time & Cost Estimate

Effort in developer-days (8h/day), assuming the D&B blockers above clear within the first 1–2 weeks (they gate Component 2's start, not Component 1's):

| Phase | Scope | Effort |
|---|---|---|
| 0 | This checklist + blocked-items coordination | 0.5–1 day |
| 1 | Foundations — schema, middleware skeleton, secrets, logging | 2–3 days |
| 1 | Intake form — Hebrew/RTL, site-matched styling, embed snippet, validation, anti-spam, emails #1/#4, GTM event | 4–6 days |
| 2 | Enrichment — D&B SOAP client, 15-component config, risk engine, cache, retry/backoff, email #2/#3 | 6–9 days |
| 3 | Admin interface — auth/roles, lead table, detail page + rendered D&B report, status pipeline w/ mandatory notes, activity log, refresh/resend, export, audit logging | 8–12 days |
| 4 | Hardening & handover — full e2e test matrix, docs, embed instructions, JSON export path | 3–5 days |
| **Total** | | **~24–36 developer-days (≈ 5–7.5 calendar weeks** at full-time pace, **longer if D&B access is slow to arrive)** |

**Cost:** effort above excludes rate — at an illustrative ₪450/hour (₪3,600/day) contractor rate, total ≈ **₪86,400–₪129,600**, plus D&B's own per-call/per-component fees (billed directly by D&B, not part of dev cost) and hosting (~$0–50/month to start on free/hobby tiers, scaling with lead volume). Adjust once your actual agreed rate is known.

---

## Recommended Stack

**Next.js (App Router) + Supabase (Postgres, built-in Auth, Row Level Security), hosted on Vercel**, exactly as the spec itself proposes in §9.6. Rationale: a single Postgres instance serves both the middleware (webhook intake, D&B enrichment jobs, email sending) and the admin mini-CRM without data duplication or a second database to keep in sync; Supabase Auth + RLS gives the two-tier permission model (admin/agent) almost for free instead of hand-rolling session/role logic; Vercel's serverless functions handle the asynchronous D&B enrichment path cleanly (webhook responds instantly, background function does the SOAP call + retry/backoff); and because the spec's own Definition of Done requires a documented schema and full JSON export for a *future* enterprise CRM migration, plain Postgres tables (not a proprietary no-code backend) keep that migration a straightforward `pg_dump`/API export rather than a bespoke unwind job. For the SOAP layer: Node's `soap` package against the D&B asmx endpoint. For email: Resend or SES with table-based inline-CSS RTL templates, test-sent against Outlook desktop/Gmail/mobile per the spec's explicit requirement.
