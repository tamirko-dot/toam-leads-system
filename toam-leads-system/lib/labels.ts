// Hebrew display labels for form enum values — shared between the form UI and
// email templates so the two never drift out of sync with each other.

export const businessSectorLabels: Record<string, string> = {
  import: "ייבוא",
  real_estate: "נדל\"ן",
  industry: "תעשייה",
  commerce: "מסחר",
  other: "אחר",
};

export const financingTypeLabels: Record<string, string> = {
  import_financing: "מימון ייבוא",
  real_estate_credit: "אשראי נדל\"ן",
  business_credit: "אשראי עסקי",
  factoring: "פקטורינג",
  other: "אחר",
};

export const annualRevenueRangeLabels: Record<string, string> = {
  up_to_5m: "עד 5M ₪",
  "5_20m": "5–20M ₪",
  "20_100m": "20–100M ₪",
  over_100m: "מעל 100M ₪",
};

// companyAgeRangeLabels, urgencyLabels, requestedAmountRangeLabels removed
// per client scope update v2.0 — requested amount is now a free numeric ILS
// value, formatted with formatILS() below instead of looked up from a map.

export function label(map: Record<string, string>, key: string | null | undefined): string {
  if (!key) return "—";
  return map[key] ?? key;
}

/** "2,500,000 ₪" — for display in emails/admin UI. Never used for CSV export
 * (plain unformatted numbers there, so spreadsheet software can sort/sum them). */
export function formatILS(amount: number | string | null | undefined): string {
  if (amount === null || amount === undefined || amount === "") return "—";
  const n = typeof amount === "string" ? Number(amount) : amount;
  if (Number.isNaN(n)) return "—";
  return `${n.toLocaleString("he-IL")} ₪`;
}
