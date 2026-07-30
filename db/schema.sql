-- ============================================================================
-- Toam Finance — Lead Intake & Enrichment System — Full Schema
-- Target: PostgreSQL (Supabase)
-- Supersedes schema_leads_activity.sql (consolidated here — tables cross-
-- reference each other via FK, so one file avoids creation-order mistakes).
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- companies — keyed by registration number (ח.פ.). Normalizes "previous leads
-- for this company" lookups and is the cache key for D&B reports.
-- ----------------------------------------------------------------------------

create table companies (
    id                  uuid primary key default gen_random_uuid(),
    registration_number char(9) not null unique
        check (registration_number ~ '^[0-9]{9}$'),
    company_name        text not null,       -- latest known name; leads keep their own submitted snapshot
    created_at          timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- lead_statuses — admin-editable pipeline (spec §9.4: "רשימת הסטטוסים ניתנת
-- לעריכה בהגדרות"). Not a hardcoded enum, so admins can add/rename/reorder
-- without a dev. Seeded with the pipeline from the spec diagram.
-- ----------------------------------------------------------------------------

create table lead_statuses (
    id              uuid primary key default gen_random_uuid(),
    key             text not null unique,      -- stable machine key, e.g. 'new', 'closed_won'
    label_he        text not null,             -- display label shown in the UI
    sort_order      int not null,
    is_closed       boolean not null default false,   -- ends the pipeline (won/lost/not_relevant)
    requires_reason boolean not null default false,   -- closed statuses require the "reason" field (spec §9.4)
    is_active       boolean not null default true,
    created_at      timestamptz not null default now()
);

insert into lead_statuses (key, label_he, sort_order, is_closed, requires_reason) values
    ('new',            'חדש',                    1, false, false),
    ('contacted',      'נוצר קשר',                2, false, false),
    ('underwriting',   'בבדיקת חיתום',            3, false, false),
    ('proposal_sent',  'נשלחה הצעה',              4, false, false),
    ('closed_won',     'עסקה נסגרה',              5, true,  false),
    ('closed_lost',    'נדחה',                    6, true,  true),
    ('not_relevant',   'לא רלוונטי / ספאם',       7, true,  true);

-- ----------------------------------------------------------------------------
-- users — admin interface accounts (two permission levels per spec §9.1).
-- id mirrors Supabase auth.users id; role drives the admin/agent split.
-- ----------------------------------------------------------------------------

-- Roles beyond 'admin'/'agent' added when Toam's real org structure was
-- confirmed: ~10 agents, 5 client managers ("מנהלי לקוח"), 1 CEO ("מנכ\"ל").
-- 'admin' is a separate TECHNICAL role, deliberately not held by any of the
-- 16 business staff — it's the only role with settings/user-management/
-- deletion/full-export access. 'manager' and 'ceo' always see every lead and
-- have full case-handling actions (status/notes/reassign/refresh/resend) on
-- any of them, same as an agent — they differ from admin only in NOT having
-- settings/user-management/deletion/export, and differ from a default agent
-- in visibility scope (see lead_visibility below). CEO reporting is a known
-- future need, not yet built.
create table users (
    id              uuid primary key default gen_random_uuid(),
    email           text not null unique,
    full_name       text not null,
    password_hash   text not null,
    role            text not null check (role in ('admin', 'ceo', 'manager', 'agent')),
    -- Only meaningful for role='agent': 'own' sees only leads assigned to
    -- them, 'all' sees everything. Admin-controlled per individual agent —
    -- NOT a role-level setting, since two agents can have different scopes.
    -- Always effectively 'all' for admin/ceo/manager regardless of this
    -- column's value (enforced in application code, not a DB constraint).
    lead_visibility text not null default 'own' check (lead_visibility in ('own', 'all')),
    is_active       boolean not null default true,
    created_at      timestamptz not null default now(),
    last_login_at   timestamptz
);

-- DB-backed sessions (not pure-JWT) so "auto-logout after inactivity" (spec
-- §9.1) can be enforced precisely server-side by checking last_activity_at,
-- and so a session can be revoked immediately (e.g. deactivating a user).
create table sessions (
    id               uuid primary key default gen_random_uuid(),
    user_id          uuid not null references users(id),
    created_at       timestamptz not null default now(),
    last_activity_at timestamptz not null default now(),
    expires_at       timestamptz not null
);

create index idx_sessions_user on sessions (user_id);

-- ----------------------------------------------------------------------------
-- system_settings — admin-editable configuration (spec §9.1: "הגדרות (נמעני
-- מיילים, ספי סיכון)"). Simple key/value store rather than dedicated columns
-- per setting, so adding a new configurable value later doesn't need a
-- migration. Seeded with the spec's proposed defaults — risk thresholds are
-- explicitly pending underwriter sign-off (phase0-requirements-checklist.md
-- item 12), so shipping them as edit-in-place config (not hardcoded) is the
-- point: signing off later is a settings-page edit, not a code change.
-- ----------------------------------------------------------------------------

create table system_settings (
    key        text primary key,
    value      jsonb not null,
    updated_at timestamptz not null default now()
);

insert into system_settings (key, value) values
    ('staff_notification_emails', '[]'),
    ('risk_thresholds', '{"score_green_min": 53, "score_yellow_min": 16}'),
    ('rate_limit_max_per_hour', '5'),
    ('dnb_outage_threshold_hours', '2'),
    -- AI web-research agent (client scope update v2.0, 2026-07-23). Defaults
    -- to disabled: the client's own prerequisites list flags LLM API
    -- credentials/budget as still pending confirmation — an admin must
    -- explicitly opt in via /admin/settings once those are in place.
    ('web_research_enabled', 'false'),
    ('web_research_model', '"claude-opus-4-8"');

-- ----------------------------------------------------------------------------
-- dnb_reports — D&B report cache, keyed per company (not per lead). A new
-- lead for the same registration number within 30 days of fetched_at reuses
-- the newest row here instead of triggering a paid call (spec §5.5).
--
-- Both the raw XML (verbatim SOAP response) and a parsed JSON view are kept:
-- raw_response_xml is the audit/reparse source of truth (survives changes to
-- our parsing logic); raw_response is what the app actually reads from.
--
-- retention_expires_at is a GENERATED column tied to fetched_at, so it can
-- never drift out of sync — it drives the hard-deletion job for the D&B
-- contractual retention limit (spec §8 default: 12 months; confirm against
-- the actual D&B contract before go-live). This is distinct from the 30-day
-- CACHE validity window, which is a business-logic freshness check computed
-- at query time (fetched_at + 30 days > now()) and deliberately not stored,
-- so a future policy tweak can't leave stale stored booleans lying around.
-- ----------------------------------------------------------------------------

create table dnb_reports (
    id                    uuid primary key default gen_random_uuid(),
    company_id            uuid not null references companies(id),

    fetched_at            timestamptz not null default now(),
    retention_expires_at  timestamptz,  -- set by trg_dnb_reports_retention below; never set directly by application code

    call_status           text not null check (call_status in ('success', 'partial', 'failed', 'not_found')),
    components_requested  text[] not null,      -- the 15 (or future config-changed) component codes actually requested
    missing_components    text[] not null default '{}', -- populated on partial responses (spec §7)

    raw_response_xml      text not null,        -- verbatim SOAP/XML response body — audit + reparse source of truth
    raw_response          jsonb not null,        -- parsed structured view the application reads from

    rank                  text,                  -- D&B Rank (1/2/3/4/NB/NA/NQ/-)
    score_current         int,
    max_credit            numeric,
    risk_indicator        text not null check (risk_indicator in ('green', 'yellow', 'red', 'gray')),
    red_flags             jsonb not null default '[]'  -- snapshot of triggered red flags for fast display without reparsing raw_response
);

create index idx_dnb_reports_company_fetched on dnb_reports (company_id, fetched_at desc);
create index idx_dnb_reports_retention       on dnb_reports (retention_expires_at);  -- drives the deletion/purge job

-- retention_expires_at can't be a GENERATED column: timestamptz + interval
-- arithmetic is classified STABLE (timezone-dependent), not IMMUTABLE, which
-- Postgres requires for generated columns. A BEFORE INSERT trigger gives the
-- same "can't drift or be forgotten" guarantee without that restriction.
create or replace function set_dnb_report_retention()
returns trigger as $$
begin
    new.retention_expires_at := new.fetched_at + interval '12 months';  -- confirm against the actual D&B contract before go-live
    return new;
end;
$$ language plpgsql;

create trigger trg_dnb_reports_retention
    before insert on dnb_reports
    for each row execute function set_dnb_report_retention();

-- ----------------------------------------------------------------------------
-- leads — one row per form submission. Repeat submissions for the same
-- registration number always create a NEW row (spec §5.5) — never overwritten.
-- ----------------------------------------------------------------------------

create table leads (
    id                  uuid primary key default gen_random_uuid(),

    -- Company link (normalizes "previous leads for this company" + D&B cache key)
    company_id          uuid not null references companies(id),
    registration_number char(9) not null
        check (registration_number ~ '^[0-9]{9}$'),   -- snapshot as submitted, should match companies.registration_number

    -- Contact person
    contact_full_name   text not null,
    contact_phone       text not null,
    contact_email       text not null,
    contact_role        text,

    -- Company details (as declared on this specific submission)
    company_name         text not null,
    business_sector      text not null check (business_sector in ('import', 'real_estate', 'industry', 'commerce', 'other')),
    annual_revenue_range   text,
    -- company_age_range (ותק) removed per client scope update v2.0 (2026-07-23)

    -- Credit request
    financing_type          text not null check (financing_type in ('import_financing', 'real_estate_credit', 'business_credit', 'factoring', 'other')),
    -- requested_amount_range (bucket dropdown) replaced by an exact ILS amount
    -- per client scope update v2.0 (2026-07-23) — free numeric input, validated
    -- positive, thousands-separator formatted client-side only (stored raw).
    requested_amount         numeric not null check (requested_amount > 0),
    financing_purpose       text check (char_length(financing_purpose) <= 500),
    -- urgency (דחיפות/טווח זמן) removed per client scope update v2.0 (2026-07-23)

    -- Legal consent
    consent_accepted      boolean not null default false,
    consent_text_version   text not null,   -- which version of the legal copy was shown, for compliance history
    consent_at              timestamptz,

    -- Source / attribution
    utm                   jsonb not null default '{}',   -- {source, medium, campaign, term, content}
    referrer_url           text,
    ip_hash                 text not null,   -- hashed, never raw IP (privacy) — used for rate limiting / spam correlation
    user_agent               text,

    -- Anti-spam outcome
    is_spam                 boolean not null default false,
    spam_reason              text,   -- 'honeypot' | 'rate_limit' | 'captcha_failed'

    -- Duplicate / repeat-inquiry handling (spec §5.5)
    is_repeat_inquiry        boolean not null default false,  -- company_id has prior lead(s)
    is_possible_duplicate      boolean not null default false, -- same reg. number + same contact email/phone within 24h
    duplicate_of_lead_id        uuid references leads(id),      -- points at the near-duplicate lead, if flagged

    -- Enrichment
    dnb_report_id             uuid references dnb_reports(id),  -- the report actually used (fresh or reused from cache)
    enrichment_status           text not null default 'pending'
        check (enrichment_status in ('pending', 'success', 'failed', 'manual_review', 'not_applicable_spam')),
    enrichment_attempts           int not null default 0,
    enrichment_last_attempt_at     timestamptz,
    enrichment_next_retry_at        timestamptz,
    risk_indicator                   text check (risk_indicator in ('green', 'yellow', 'red', 'gray')),  -- denormalized from dnb_reports for fast list/filter
    risk_red_flags                    jsonb not null default '[]',                                        -- denormalized copy, same reason

    -- Pipeline
    status_id                uuid not null,
    assigned_agent_id           uuid references users(id),
    closed_reason                 text,   -- required by app logic when status.requires_reason = true

    created_at                       timestamptz not null default now(),
    updated_at                        timestamptz not null default now(),

    -- Admin "delete lead" (spec §9.1) is a SOFT delete, not a SQL DELETE:
    -- hard-deleting would either cascade away the cost-reconciliation log
    -- (dnb_call_log) and audit trail (activity_log) — both compliance-
    -- relevant per spec §8 — or fail on the FK constraints protecting them.
    -- A genuine privacy-law erasure request (spec §8: "זכות... מחיקה") is a
    -- separate, deliberate operation to design later, not the routine admin
    -- action this button performs.
    deleted_at                         timestamptz,
    deleted_by_user_id                   uuid references users(id),

    constraint fk_leads_status foreign key (status_id) references lead_statuses(id)
);

create index idx_leads_deleted_at on leads (deleted_at) where deleted_at is not null;

create index idx_leads_company        on leads (company_id, created_at desc);
create index idx_leads_status         on leads (status_id);
create index idx_leads_assigned_agent on leads (assigned_agent_id);
create index idx_leads_risk           on leads (risk_indicator);
create index idx_leads_created_at     on leads (created_at desc);
create index idx_leads_reg_number     on leads (registration_number);

-- Free-text search across the fields the admin table search box hits (spec §9.2).
-- Verified empirically against real Postgres 16 with real Hebrew company names
-- (see db/hebrew_fts_verification.md for the full test transcript) — Hebrew
-- words tokenize correctly under to_tsvector('simple', ...), hyphenated names
-- index both as a compound token and as split parts, mixed Hebrew/English
-- names tokenize both scripts independently, and prefix search via `word:*`
-- works for "search as you type" partial matches. One documented gotcha: the
-- ubiquitous 'בע"מ' suffix splits into two generic tokens ('בע' and 'מ') due
-- to the inner geresh character — harmless, since that suffix carries no
-- distinguishing search value on any Israeli company name anyway.
create index idx_leads_search on leads
    using gin (to_tsvector('simple', coalesce(company_name, '') || ' ' || coalesce(contact_full_name, '') || ' ' || coalesce(contact_phone, '') || ' ' || registration_number));

-- ----------------------------------------------------------------------------
-- lead_attachments — optional supporting documents uploaded with the form
-- (client scope update v2.0, 2026-07-23). Up to 5 files/10MB each, PDF/JPG/
-- PNG/DOCX/XLSX. storage_key is a private object-storage key, NEVER a public
-- URL — access is only ever through an authenticated admin route that streams
-- the file server-side, per the client's explicit "never public URLs"
-- requirement. content_type is what the SERVER detected from the file's
-- actual bytes (e.g. via magic-number sniffing), not the client-supplied
-- extension — an upload can't be trusted to self-report its own type.
-- malware_scan_status gates visibility: a file is not retrievable by anyone
-- until it's 'clean' (see application-layer note in the API route).
-- retention_expires_at is deliberately nullable with no default: the client's
-- own scope note says retention values are "pending legal counsel" —
-- shipping a guessed default here (unlike D&B's 12-month placeholder, which
-- the client explicitly OK'd as a placeholder) would risk deleting evidence
-- prematurely or over-retaining sensitive PII (ID copies) before that policy
-- is actually confirmed. Do not compute/enforce deletion until it's set.
-- ----------------------------------------------------------------------------

create table lead_attachments (
    id                   uuid primary key default gen_random_uuid(),
    lead_id              uuid not null references leads(id),

    file_title           text not null check (file_title in ('financial_report', 'appraisal', 'id_copy', 'incorporation_certificate', 'other')),
    custom_title_text    text,   -- only used when file_title = 'other'

    original_filename    text not null,
    content_type         text not null,   -- server-detected, not client-supplied
    file_size_bytes      bigint not null check (file_size_bytes > 0 and file_size_bytes <= 10485760),  -- 10MB cap enforced at the DB level too, defense in depth
    storage_key          text not null,   -- private object-storage key; resolved to a stream server-side only

    malware_scan_status  text not null default 'pending' check (malware_scan_status in ('pending', 'clean', 'infected', 'scan_failed')),

    retention_expires_at timestamptz,   -- intentionally unset until legal confirms a policy — see header comment
    deleted_at            timestamptz,   -- soft delete, same reasoning as leads.deleted_at (audit trail preservation)

    created_at             timestamptz not null default now()
);

create index idx_lead_attachments_lead on lead_attachments (lead_id);
create index idx_lead_attachments_retention on lead_attachments (retention_expires_at) where retention_expires_at is not null;

-- ----------------------------------------------------------------------------
-- web_research_reports — the AI web-research agent's output (client scope
-- update v2.0, 2026-07-23), one row per lead. Unlike dnb_reports, this is NOT
-- cached/shared across leads for the same company: the spec's own input list
-- includes the contact person's name, so results are genuinely lead-specific,
-- not company-specific — every lead gets its own fresh run. That's also why
-- there's no separate call-log table here the way D&B needed one: without a
-- cache-reuse distinction to track, one table covers both "what ran" and
-- "what it found".
--
-- Hard rule from the client (non-negotiable, enforce in application code too,
-- not just here): red_flag_count NEVER feeds into leads.risk_indicator or
-- dnb_reports — it is a wholly separate ⚑N signal shown alongside the D&B
-- risk indicator, not blended into it.
-- ----------------------------------------------------------------------------

create table web_research_reports (
    id                 uuid primary key default gen_random_uuid(),
    lead_id            uuid not null references leads(id),

    status             text not null check (status in ('success', 'failed', 'disabled')),
    model              text,          -- which model actually served this run (config-driven, may change over time)
    prompt_version     text,          -- which prompt template version — for auditing changes to output over time

    general_profile    text,          -- 2-4 sentence company profile, Hebrew
    notable_findings   jsonb not null default '[]',  -- [{text, source_url}]
    red_flags          jsonb not null default '[]',  -- [{description, source_url}]
    red_flag_count     int not null default 0,       -- the "⚑N" count shown in the UI

    error_message      text,          -- populated on status='failed' — surfaced as "web scan not completed", not a raw error

    input_tokens       int,
    output_tokens      int,
    cost_usd           numeric,       -- for cost reconciliation, same spirit as D&B's dnb_call_log

    created_at          timestamptz not null default now()
);

create index idx_web_research_lead on web_research_reports (lead_id);

-- leads.web_research_status drives the same "due for processing" polling
-- pattern as enrichment_status (see processDueWebResearch in
-- lib/webResearch/service.ts) but is a wholly separate column/state machine —
-- one feature's failure or backoff must never block or delay the other (the
-- client's explicit "parallel to / independent of D&B" requirement).
-- web_research_report_id points at the report actually used, same shape as
-- leads.dnb_report_id -> dnb_reports.
alter table leads add column web_research_status text not null default 'pending'
    check (web_research_status in ('pending', 'success', 'failed', 'disabled'));
alter table leads add column web_research_report_id uuid references web_research_reports(id);

create index idx_leads_web_research_pending on leads (web_research_status) where web_research_status = 'pending';

-- ----------------------------------------------------------------------------
-- dnb_call_log — every actual attempt to reach D&B (success, failure, retry),
-- distinct from dnb_reports: a cache reuse never appears here, only real
-- network attempts do. This is the cost-reconciliation trail (spec §5.5:
-- "לתעד כל קריאה — תאריך, ח.פ., רכיבים שנצרכו").
-- ----------------------------------------------------------------------------

create table dnb_call_log (
    id                     uuid primary key default gen_random_uuid(),
    lead_id                uuid not null references leads(id),
    company_id             uuid not null references companies(id),
    registration_number    char(9) not null check (registration_number ~ '^[0-9]{9}$'),

    requested_components   text[] not null,
    initiated_by            text not null check (initiated_by in ('system_auto', 'admin_refresh')),
    initiated_by_user_id      uuid references users(id),
    attempt_number              int not null default 1,   -- 1/2/3 across the retry backoff sequence (spec §7)

    status                        text not null check (status in ('success', 'failed', 'timeout', 'not_found')),
    error_message                    text,
    resulting_report_id                uuid references dnb_reports(id),  -- null on failure

    cost_confirmed                       boolean not null default false,  -- admin_refresh requires explicit cost confirmation (spec §9.3)
    created_at                             timestamptz not null default now(),

    constraint chk_refresh_has_user check ((initiated_by = 'admin_refresh') = (initiated_by_user_id is not null))
);

create index idx_dnb_call_log_lead    on dnb_call_log (lead_id, created_at desc);
create index idx_dnb_call_log_company on dnb_call_log (company_id, created_at desc);

-- ----------------------------------------------------------------------------
-- email_log — status of every email sent per lead (spec §8: "סטטוס שליחת כל
-- אחד מהמיילים"), separate from activity_log so delivery-provider callbacks
-- (delivered/bounced) can update a row without touching the append-only log.
-- ----------------------------------------------------------------------------

create table email_log (
    id                  uuid primary key default gen_random_uuid(),
    -- nullable: 'dnb_outage_alert' is a system-wide admin email, not tied to one lead
    lead_id             uuid references leads(id),

    email_type          text not null check (email_type in ('raw_notification', 'enriched_summary', 'failure_alert', 'applicant_confirmation', 'dnb_outage_alert')),
    is_resend            boolean not null default false,  -- true when sent via the admin "resend" action

    recipient_email        text not null,
    subject                  text not null,

    status                    text not null default 'queued' check (status in ('queued', 'sent', 'delivered', 'failed', 'bounced')),
    provider_message_id         text,   -- SendGrid/SES/Resend message id, for tracing
    error_message                  text,

    sent_at                          timestamptz,
    created_at                         timestamptz not null default now()
);

create index idx_email_log_lead on email_log (lead_id, created_at desc);

-- ----------------------------------------------------------------------------
-- lead_notes — free-text notes on a lead (spec §9.3), distinct from the
-- automatic activity_log. A status-change note lives on activity_log instead
-- (physically bound to that status-change record); this table is only for
-- standalone notes an agent adds outside a status transition.
-- ----------------------------------------------------------------------------

create table lead_notes (
    id                uuid primary key default gen_random_uuid(),
    lead_id           uuid not null references leads(id),
    author_user_id     uuid not null references users(id),
    note_text            text not null,
    created_at             timestamptz not null default now()
);

create index idx_lead_notes_lead on lead_notes (lead_id, created_at desc);

-- ----------------------------------------------------------------------------
-- activity_log — append-only audit trail. Covers every event type the spec
-- requires to be logged: lead intake, each email send, enrichment lifecycle,
-- status changes (with mandatory note), notes, agent assignment, report
-- views (compliance-critical, spec §"Audit Trail מלא"), report refresh,
-- export, and admin logins.
-- ----------------------------------------------------------------------------

create table activity_log (
    id           uuid primary key default gen_random_uuid(),

    -- null lead_id = system-wide event (e.g. login, bulk export, D&B outage alert)
    lead_id      uuid references leads(id),
    -- null user_id = system-generated event (e.g. automated email send, automated enrichment retry)
    user_id      uuid references users(id),

    event_type   text not null check (event_type in (
        'lead_created',
        'email_sent', 'email_send_failed',
        'enrichment_started', 'enrichment_success', 'enrichment_failed', 'enrichment_queued',
        'status_changed',
        'note_added',
        'agent_assigned',
        'report_viewed',        -- fired on every D&B report view in the admin UI — compliance requirement, not optional
        'report_refreshed',     -- paid D&B refresh, distinct from cache reuse
        'export',
        'login', 'logout',
        'lead_deleted',
        'user_created', 'user_updated',
        'settings_updated',
        -- Client scope update v2.0 (2026-07-23):
        'attachment_uploaded', 'attachment_viewed', 'attachment_downloaded',  -- every view/download logged per the client's explicit requirement
        'web_research_completed', 'web_research_failed'
    )),

    -- populated only for event_type = 'status_changed'
    from_status_id uuid references lead_statuses(id),
    to_status_id    uuid references lead_statuses(id),

    -- the mandatory free-text note on every status change (spec §9.4), or a
    -- general human-readable description for other event types
    note           text,

    -- flexible extra payload: e.g. {"email_log_id": "...", "email_type": "enriched_summary"},
    -- {"export_filter": {...}, "row_count": 42}, {"dnb_call_log_id": "..."}, {"ip": "..."}
    metadata       jsonb not null default '{}',

    created_at     timestamptz not null default now()
);

create index idx_activity_lead    on activity_log (lead_id, created_at desc);
create index idx_activity_user    on activity_log (user_id, created_at desc);
create index idx_activity_type    on activity_log (event_type, created_at desc);
create index idx_activity_created on activity_log (created_at desc);

-- Enforce append-only at the DB level: audit trail integrity is a compliance
-- requirement, not a convention. Note: REVOKE alone is NOT sufficient — it's
-- silently bypassed by the table owner or any superuser connection, which is
-- exactly how most application backends (including Supabase's service role)
-- connect. Verified empirically: a REVOKE-only version of this table let an
-- UPDATE and a DELETE through unopposed under the postgres superuser role.
-- A trigger fires regardless of role, so it's the actual enforcement here;
-- the REVOKE is kept as defense-in-depth for any lower-privileged role.
revoke update, delete on activity_log from public;

create or replace function prevent_activity_log_mutation()
returns trigger as $$
begin
    raise exception 'activity_log is append-only: % is not permitted', TG_OP;
end;
$$ language plpgsql;

create trigger trg_activity_log_no_update
    before update on activity_log
    for each row execute function prevent_activity_log_mutation();

create trigger trg_activity_log_no_delete
    before delete on activity_log
    for each row execute function prevent_activity_log_mutation();

-- ----------------------------------------------------------------------------
-- updated_at maintenance for leads
-- ----------------------------------------------------------------------------

create or replace function set_updated_at()
returns trigger as $$
begin
    new.updated_at = now();
    return new;
end;
$$ language plpgsql;

create trigger trg_leads_updated_at
    before update on leads
    for each row execute function set_updated_at();
