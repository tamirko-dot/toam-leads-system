"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Script from "next/script";

declare global {
  interface Window {
    dataLayer?: unknown[];
    turnstile?: {
      render: (container: HTMLElement, options: Record<string, unknown>) => string;
    };
  }
}

const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
// Placeholder pending the client confirming the exact privacy-policy page URL (scope update v2.0, item 1).
const PRIVACY_POLICY_URL = "https://toam.co.il";

type FormState = {
  contactFullName: string;
  contactPhone: string;
  contactEmail: string;
  contactRole: string;
  companyName: string;
  registrationNumber: string;
  businessSector: string;
  annualRevenueRange: string;
  financingType: string;
  requestedAmount: string; // raw digits only, e.g. "2500000" — formatted for display, coerced to number on submit
  financingPurpose: string;
  consentAccepted: boolean;
  website: string; // honeypot
};
// companyAgeRange, urgency removed per client scope update v2.0 (2026-07-23)

const initialState: FormState = {
  contactFullName: "",
  contactPhone: "",
  contactEmail: "",
  contactRole: "",
  companyName: "",
  registrationNumber: "",
  businessSector: "",
  annualRevenueRange: "",
  financingType: "",
  requestedAmount: "",
  financingPurpose: "",
  consentAccepted: false,
  website: "",
};

function readUtmFromLocation(): Record<string, string> {
  if (typeof window === "undefined") return {};
  const params = new URLSearchParams(window.location.search);
  const utm: Record<string, string> = {};
  for (const key of ["source", "medium", "campaign", "term", "content"]) {
    const value = params.get(`utm_${key}`);
    if (value) utm[key] = value;
  }
  return utm;
}

function postHeightToParent() {
  if (typeof window === "undefined" || window.parent === window) return;
  const height = document.documentElement.scrollHeight;
  window.parent.postMessage({ type: "toam-lead-form-resize", height }, "*");
}

export default function LeadForm() {
  const [form, setForm] = useState<FormState>(initialState);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const turnstileTokenRef = useRef<string>("");
  const turnstileContainerRef = useRef<HTMLDivElement>(null);
  const utmRef = useRef<Record<string, string>>({});

  useEffect(() => {
    utmRef.current = readUtmFromLocation();
  }, []);

  useEffect(() => {
    postHeightToParent();
  });

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  function validateClientSide(): Record<string, string> {
    const e: Record<string, string> = {};
    if (form.contactFullName.trim().length < 2) e.contactFullName = "יש להזין שם מלא";
    if (!/^05\d-?\d{7}$/.test(form.contactPhone.trim())) e.contactPhone = "מספר טלפון נייד לא תקין (05X-XXXXXXX)";
    if (!/^\S+@\S+\.\S+$/.test(form.contactEmail.trim())) e.contactEmail = "כתובת אימייל לא תקינה";
    if (!form.companyName.trim()) e.companyName = "יש להזין שם חברה";
    if (!/^\d{9}$/.test(form.registrationNumber.trim())) e.registrationNumber = "מספר ח.פ. חייב להיות 9 ספרות";
    if (!form.businessSector) e.businessSector = "יש לבחור תחום פעילות";
    if (!form.financingType) e.financingType = "יש לבחור סוג מימון";
    if (!form.requestedAmount || Number(form.requestedAmount) <= 0) e.requestedAmount = "יש להזין סכום מבוקש חיובי";
    if (!form.consentAccepted) e.consentAccepted = "יש לאשר את תנאי השימוש ומדיניות הפרטיות";
    return e;
  }

  async function handleSubmit(ev: FormEvent) {
    ev.preventDefault();
    const clientErrors = validateClientSide();
    setErrors(clientErrors);
    if (Object.keys(clientErrors).length > 0) return;

    setSubmitting(true);
    setSubmitError(null);

    const token = turnstileTokenRef.current || (TURNSTILE_SITE_KEY ? "" : "dev-bypass-token");
    if (!token) {
      setSubmitError("אימות אנטי-ספאם עדיין נטען, נסה שוב בעוד רגע.");
      setSubmitting(false);
      return;
    }

    try {
      const res = await fetch("/api/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          requestedAmount: Number(form.requestedAmount),
          turnstileToken: token,
          utm: utmRef.current,
          referrerUrl: typeof document !== "undefined" ? document.referrer : undefined,
        }),
      });

      if (!res.ok) {
        setSubmitError("אירעה שגיאה בשליחת הטופס. נסה שוב.");
        setSubmitting(false);
        return;
      }

      const conversionPayload = { event: "toam_lead_form_submit", form_name: "lead_intake", ...utmRef.current };

      if (window.parent !== window) {
        // Embedded in an iframe on toam.co.il — GTM-M744M5N lives on that PARENT
        // page, not in this iframe's own isolated window. Pushing to our own
        // window.dataLayer here would silently never reach it. The embed loader
        // script running on the parent page (app/api/embed-script) relays this
        // message into the parent's real dataLayer.
        window.parent.postMessage({ type: "toam-lead-form-submit", ...conversionPayload }, "*");
      } else {
        // Not embedded (e.g. viewed directly for testing) — push locally so the
        // event still fires somewhere sensible.
        window.dataLayer = window.dataLayer || [];
        window.dataLayer.push(conversionPayload);
      }

      setSubmitted(true);
    } catch {
      setSubmitError("אירעה שגיאה בשליחת הטופס. בדוק את החיבור ונסה שוב.");
    } finally {
      setSubmitting(false);
    }
  }

  useEffect(() => {
    if (!TURNSTILE_SITE_KEY || !turnstileContainerRef.current || !window.turnstile) return;
    window.turnstile.render(turnstileContainerRef.current, {
      sitekey: TURNSTILE_SITE_KEY,
      callback: (token: string) => {
        turnstileTokenRef.current = token;
      },
    });
  }, [submitted]);

  if (submitted) {
    return (
      <div className="max-w-xl mx-auto p-8 text-center" dir="rtl">
        <h2 className="text-xl font-bold text-brand-accent mb-2">פנייתך התקבלה בהצלחה</h2>
        <p className="text-gray-600">נציג תואם יחזור אליך בהקדם.</p>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="max-w-xl mx-auto p-4 sm:p-6" dir="rtl" noValidate>
      {TURNSTILE_SITE_KEY && (
        <Script src="https://challenges.cloudflare.com/turnstile/v0/api.js" strategy="afterInteractive" />
      )}

      <h1 className="text-xl font-bold text-brand-accent mb-6">פנייה לבחינת בקשת מימון</h1>

      {/* Honeypot — visually hidden, not display:none (some bots skip that), never seen by real users.
          A large negative `left` offset is an LTR-only hiding trick — on this RTL-directioned page it
          blew up the document's horizontal scrollWidth to ~11000px (caught via a full-page screenshot,
          not visible from the API/curl testing done earlier). clip+fixed-size is direction-agnostic. */}
      <div
        style={{ position: "absolute", width: "1px", height: "1px", overflow: "hidden", clip: "rect(0,0,0,0)", whiteSpace: "nowrap" }}
        aria-hidden="true"
      >
        <label htmlFor="website">אל תמלא שדה זה</label>
        <input
          id="website"
          name="website"
          type="text"
          tabIndex={-1}
          autoComplete="off"
          value={form.website}
          onChange={(e) => set("website", e.target.value)}
        />
      </div>

      <Section title="פרטי איש קשר">
        <Field label="שם מלא *" error={errors.contactFullName}>
          <input className={inputClass} value={form.contactFullName} onChange={(e) => set("contactFullName", e.target.value)} />
        </Field>
        <Field label="טלפון נייד *" error={errors.contactPhone}>
          <input className={inputClass} placeholder="050-1234567" value={form.contactPhone} onChange={(e) => set("contactPhone", e.target.value)} />
        </Field>
        <Field label="אימייל *" error={errors.contactEmail}>
          <input className={inputClass} type="email" value={form.contactEmail} onChange={(e) => set("contactEmail", e.target.value)} />
        </Field>
        <Field label="תפקיד בחברה">
          <input className={inputClass} value={form.contactRole} onChange={(e) => set("contactRole", e.target.value)} />
        </Field>
      </Section>

      <Section title="פרטי העסק">
        <Field label="שם החברה *" error={errors.companyName}>
          <input className={inputClass} value={form.companyName} onChange={(e) => set("companyName", e.target.value)} />
        </Field>
        <Field label="מספר ח.פ. / עוסק מורשה *" error={errors.registrationNumber}>
          <input className={inputClass} inputMode="numeric" maxLength={9} value={form.registrationNumber} onChange={(e) => set("registrationNumber", e.target.value.replace(/\D/g, ""))} />
        </Field>
        <Field label="תחום פעילות *" error={errors.businessSector}>
          <select className={inputClass} value={form.businessSector} onChange={(e) => set("businessSector", e.target.value)}>
            <option value="">בחר/י</option>
            <option value="import">ייבוא</option>
            <option value="real_estate">נדל&quot;ן</option>
            <option value="industry">תעשייה</option>
            <option value="commerce">מסחר</option>
            <option value="other">אחר</option>
          </select>
        </Field>
        <Field label="מחזור שנתי משוער">
          <select className={inputClass} value={form.annualRevenueRange} onChange={(e) => set("annualRevenueRange", e.target.value)}>
            <option value="">בחר/י</option>
            <option value="up_to_5m">עד 5M ₪</option>
            <option value="5_20m">5–20M ₪</option>
            <option value="20_100m">20–100M ₪</option>
            <option value="over_100m">מעל 100M ₪</option>
          </select>
        </Field>
      </Section>

      <Section title="בקשת האשראי">
        <Field label="סוג המימון המבוקש *" error={errors.financingType}>
          <select className={inputClass} value={form.financingType} onChange={(e) => set("financingType", e.target.value)}>
            <option value="">בחר/י</option>
            <option value="import_financing">מימון ייבוא</option>
            <option value="real_estate_credit">אשראי נדל&quot;ן</option>
            <option value="business_credit">אשראי עסקי</option>
            <option value="factoring">פקטורינג</option>
            <option value="other">אחר</option>
          </select>
        </Field>
        <Field label="סכום מבוקש (₪) *" error={errors.requestedAmount}>
          <input
            className={inputClass}
            inputMode="numeric"
            placeholder="לדוגמה: 2,500,000"
            value={form.requestedAmount ? Number(form.requestedAmount).toLocaleString("en-US") : ""}
            onChange={(e) => set("requestedAmount", e.target.value.replace(/\D/g, ""))}
          />
        </Field>
        <Field label="מטרת האשראי">
          <textarea
            className={inputClass}
            maxLength={500}
            rows={3}
            placeholder="לדוגמה: רכישת נכס, מימון הון חוזר, אשראי לצורך השקעה, מימון עסקת ייבוא..."
            value={form.financingPurpose}
            onChange={(e) => set("financingPurpose", e.target.value)}
          />
        </Field>
      </Section>

      <div className="mt-4">
        <label className="flex items-start gap-2 text-sm text-gray-700">
          <input
            type="checkbox"
            className="mt-1"
            checked={form.consentAccepted}
            onChange={(e) => set("consentAccepted", e.target.checked)}
          />
          <span>
            הנני מאשר/ת את{" "}
            {/* Exact privacy-policy URL still pending client confirmation (scope update v2.0,
                item 1) — placeholder points at the site root so the link is never broken. */}
            <a href={PRIVACY_POLICY_URL} className="text-brand-accent underline" target="_blank" rel="noreferrer">
              תנאי השימוש ומדיניות הפרטיות
            </a>
          </span>
        </label>
        {errors.consentAccepted && <p className="text-red-600 text-xs mt-1">{errors.consentAccepted}</p>}
        <p className="text-xs text-gray-500 mt-2">
          בשליחת הטופס הנך מאשר/ת כי הפרטים נמסרים בהסכמה, וכי תואם מימון בע&quot;מ רשאית לבצע בדיקת מידע עסקי אודות
          החברה, לרבות באמצעות מאגרי מידע חיצוניים, לצורך בחינת הבקשה.
        </p>
      </div>

      {TURNSTILE_SITE_KEY && <div ref={turnstileContainerRef} className="mt-4" />}

      {submitError && <p className="text-red-600 text-sm mt-4">{submitError}</p>}

      <button
        type="submit"
        disabled={submitting}
        className="mt-6 w-full sm:w-auto px-8 py-3 rounded-md font-bold text-white bg-brand-accent hover:opacity-90 disabled:opacity-50 transition"
      >
        {submitting ? "שולח..." : "שליחת הפנייה"}
      </button>
    </form>
  );
}

const inputClass =
  "w-full border-2 border-gray-400 bg-white rounded-md px-3 py-2 text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-brand-gold focus:border-brand-accent";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="mb-6 border-t border-gray-200 pt-4 first:border-t-0 first:pt-0">
      <legend className="text-sm font-bold text-brand-accent mb-3">{title}</legend>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">{children}</div>
    </fieldset>
  );
}

function Field({ label, error, children }: { label: string; error?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block text-sm text-gray-700 mb-1">{label}</span>
      {children}
      {error && <span className="block text-red-600 text-xs mt-1">{error}</span>}
    </label>
  );
}
