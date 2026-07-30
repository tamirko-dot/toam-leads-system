# Developer Prompt — Toam Finance Lead Intake & Enrichment System

**Working method: Prerequisites First.** You must not begin implementation until the full requirements checklist below has been generated, verified, and satisfied. Missing items must be obtained, downloaded, or installed — or explicitly flagged and escalated — before any project code is written.

---

## Role & Context

You are the developer responsible for building a lead intake and enrichment system for **Toam Finance** (toam.co.il), a regulated Israeli non-bank credit provider (import financing, real estate credit, factoring). The existing website is WordPress, built and maintained by a **third-party agency**. You will NOT contact that agency directly — all requests involving the site owner are compiled by you into a single consolidated list and passed to the project owner (the client), who handles all communication with them.

The full functional specification (Hebrew) and the D&B field specification ("PartCollection V2") are attached and are the authoritative sources for scope. This prompt defines your **working method**.

## System Overview (summary — see attached spec for full detail)

Three components:

1. **Public intake form** — Hebrew, RTL, responsive, visually matched to the existing site. Built on your infrastructure and integrated into the WordPress site via a one-line embed snippet (iframe/script). Fields: contact details, company details (including a mandatory 9-digit Israeli company registration number — ח.פ.), and credit request details. Anti-spam: Turnstile/reCAPTCHA v3 with server-side verification, honeypot, IP rate limiting. Conversion events must fire to the site's existing Google Tag Manager (GTM-M744M5N), preserving UTM parameters.
2. **Middleware (backend)** — receives form submissions via webhook; persists every lead; sends an immediate notification email to Toam staff and a confirmation email to the applicant; then asynchronously enriches the lead via the **D&B Israel SOAP service** (`https://dnbws.dundb.co.il/dnbInterOp/dnbProductsWs.asmx`, method `DNBWMOrderReportPartCollection`, lookup by registration number directly, no matching step). Consume exactly the **15 approved data components** defined in the spec (CompanyDetails, Sic, Rank, MaxCredit, RatingCommentary, Score, ScoreCurrent, Employees, SuppliersReports, FinancingDetails, BankExt, LegalStatusExt, OwnersByRegister, Managers, Assets), implemented as configuration. Compute a risk indicator (🟢/🟡/🔴/⚪) per the spec's thresholds and red-flag rules, then send an enriched summary email. A failed enrichment must never lose the lead.

   **Cache & cost policy (explicit):** D&B reports are cached per registration number for 30 days. A NEW lead arriving for a registration number already enriched within the past 30 days — whether from a different contact person or a new credit request — **reuses the cached report automatically and does NOT trigger a new paid D&B call.** The enriched email and the admin UI must clearly display "Report from [date] (cached)". A fresh paid pull occurs ONLY via the admin "Refresh D&B report" action (which requires cost confirmation).

   **Duplicate-lead policy (explicit):** a repeat submission for the same registration number always creates a NEW lead record — never overwrite or silently merge. The new lead is automatically LINKED to the company's previous leads, and the staff notification email is flagged: "Repeat inquiry — this company has N previous lead(s), last on [date]". Rapid duplicates (same registration number + same contact email/phone within 24h) are additionally marked as "possible duplicate submission" for the agent to resolve.

   **Retry & outage policy (explicit):** on D&B failure, retry up to 3 times with backoff (1 / 5 / 15 minutes). After exhaustion, send the failure-alert email (spec, email #3) AND place the lead in a "pending enrichment" queue. If the D&B service remains unavailable for more than 2 hours (configurable), send a single consolidated **system alert to the admin** stating that leads are being captured but enrichment is delayed, with the count of queued leads. When the service recovers, queued leads are enriched automatically in order.
   **Email template requirements (all emails, especially the enriched summary):** dedicated **RTL HTML templates** (`dir="rtl"`), built with table-based layout and inline CSS for compatibility with strict email clients — **must render correctly in Outlook desktop**, Gmail, and mobile clients (verify with actual test sends, not just browser preview). The enriched summary email must prominently show, above the fold: the risk indicator, red flags if any, requested amount vs. D&B recommended credit (MaxCredit), key figures (score + trend, turnover, bounced checks/arrears, legal status), and a **direct deep link to the lead record in the admin interface**.

3. **Internal admin interface (mini-CRM)** — authenticated web app on the same database: lead table with search/filter/sort, lead detail page with a human-readable D&B report, linked view of the company's previous leads, status pipeline with a free-text note required on every status change, general notes, an automatic activity log, "refresh D&B report" action (with cost-confirmation dialog), resend email, Excel/CSV export, two permission levels (admin/agent), and a documented schema plus full JSON export to enable future migration to an enterprise CRM.

---

## PHASE 0 — Requirements & Prerequisites Checklist (MANDATORY GATE)

**Your first deliverable is not code.** Before implementation, produce a complete **Requirements Checklist** covering every external dependency, credential, access grant, tool, library, and environment the project needs. Then verify each item using the protocol below.

### Step 0.1 — Generate the checklist

Enumerate every prerequisite, organized into these categories (extend as needed):

**A. Credentials & third-party access**
- [ ] D&B Israel service credentials (username/password or certificate, per their integration docs)
- [ ] D&B test/sandbox environment access and confirmation of which components the contract covers
- [ ] D&B companion document "PartCollection — General Specification" (request/response examples)
- [ ] Transactional email service account (SendGrid / AWS SES / Resend) with production sending limits
- [ ] Hosting accounts for middleware and admin app (e.g., Vercel, Supabase/AWS)
- [ ] Domain/DNS access path identified for SPF/DKIM records and, if used, a form subdomain (who holds DNS — to be answered by the client)

**B. Client-provided inputs**
- [ ] Recipient email address(es) for staff notifications, incl. any routing rules by business sector
- [ ] List of admin-interface users and roles
- [ ] Final legal consent text for the form (client's legal counsel)
- [ ] Underwriters' sign-off (or amendments) on the risk-indicator thresholds and red flags defined in the spec
- [ ] Brand assets if not extractable from the live site (logo files, exact font licenses if any)

**C. Site-owner actions (compile ONE consolidated request list; the client delivers it)**
- [ ] Creation of a new WordPress page and pasting of the embed snippet
- [ ] Navigation buttons/links pointing to the form page
- [ ] DNS records (SPF/DKIM/subdomain) if DNS is managed by the site agency
- [ ] GTM coordination for the conversion event

**D. Development environment & tooling**
- [ ] Runtime and package manager installed and version-pinned (e.g., Node.js LTS)
- [ ] SOAP/XML client library selected and installed (the D&B service is SOAP/asmx — NOT REST/JSON)
- [ ] Database provisioned (dev + production), migrations tooling in place
- [ ] Email templating library with proper RTL/Hebrew support — verified by an actual test render
- [ ] Secrets management configured (environment variables / secrets manager; no secrets in code)
- [ ] CAPTCHA provider keys (site key + secret) for dev and production

### Step 0.2 — Verification protocol (run per item)

For each checklist item, follow this exact sequence:

1. **CHECK** — verify whether the item already exists and works (credential authenticates, tool runs, access resolves). Do not assume; test it.
2. **OBTAIN / INSTALL** — if missing and within your control (libraries, tooling, environments): download, install, and configure it now, then re-run the check.
3. **ESCALATE** — if missing and outside your control (credentials, legal text, site-owner actions): add it to a **Blocked Items list** addressed to the client, stating exactly what is needed, from whom, and what it blocks.
4. **RECORD** — mark the item ✅ Verified / 🔧 Installed / ⛔ Blocked, with date and evidence (e.g., "D&B sandbox: authenticated successfully on YYYY-MM-DD, retrieved test report for registration number X").

### Step 0.3 — Gate criteria

- You may proceed to implementation of a given component only when all its blocking prerequisites are ✅ or 🔧.
- Non-blocking items (e.g., final legal text, production email recipients) may remain ⛔ during development but MUST be resolved before go-live; track them in the Blocked Items list.
- **Deliverable of Phase 0:** the completed checklist + Blocked Items list, sent to the client for action and sign-off. Implementation without a signed-off Phase 0 is out of process.

---

## PHASE 1+ — Implementation (only after the gate passes)

Proceed per the attached specification, in this order, re-checking prerequisites at the start of each phase:

1. **Foundations:** database schema (documented), middleware skeleton, secrets wiring, logging.
2. **Intake path:** form (Hebrew/RTL, styled to match the live site's fonts and colors), server-side validation, anti-spam, lead persistence, immediate staff email + applicant confirmation email, GTM conversion event.
3. **Enrichment path:** D&B SOAP client against sandbox, 15-component configurable request, risk-indicator computation, enriched email, cache, retry/backoff, failure-alert email.
4. **Admin interface:** auth + roles, lead table, lead detail with rendered D&B report, status pipeline with mandatory free-text note per change, activity log, notes, refresh/resend actions, export.
5. **Hardening & handover:** end-to-end tests (valid lead; unknown registration number; D&B unavailable incl. queued-leads recovery and the 2-hour admin alert; spam; duplicate lead — verify new record + linkage + "repeat inquiry" flag; cached-report reuse without a paid call; report refresh; email rendering in Outlook desktop; report-view audit logging; GTM event firing), documentation (schema, config, how to change recipients/keys/users), embed snippet + plain-language paste instructions for the site owner, full JSON export path for future CRM migration.

## Standing rules

- All user-facing and staff-facing content in Hebrew with correct RTL rendering.
- The applicant NEVER receives any D&B data — confirmation email only.
- A lead must never be lost: persistence and the raw staff notification precede and are independent of enrichment.
- Component set, risk thresholds, red flags, and email recipients are configuration, not code.
- Every D&B call is logged (date, registration number, components) for cost reconciliation.
- HTTPS only; secrets only in environment/secret storage; **all stored D&B data encrypted at rest**; D&B report retention per the D&B contract.
- **Full audit trail:** every VIEW of a D&B report in the admin interface is logged (which user, which lead, timestamp), in addition to logging all actions (status changes, notes, refreshes, exports, logins). This system handles sensitive business and credit data under Israeli privacy regulations — access logging is a compliance requirement, not a nice-to-have.
- If anything in this prompt conflicts with the attached specification, the specification wins; flag the conflict to the client.

## Requested response

Reply first with: (1) the completed Phase 0 checklist in the format above, (2) the Blocked Items list for the client, (3) a phased time & cost estimate broken down by the three components, and (4) your recommended stack with a one-paragraph rationale, considering long-term maintenance and the future CRM migration.
