/**
 * Typed models for the 15 approved D&B PartCollection components (spec §5.2).
 * Field names, types, and value codes are taken directly from the official
 * "PartCollection V2 — איפיון רכיבי מידע" document (component tables 0, 1, 3,
 * 4, 5, 6, 7, 11, 15, 17, 18, 20, 22, 24, 31 respectively).
 *
 * NOT verified: the actual SOAP/XML wire format (element nesting, namespace,
 * how these fields are serialized in a real response). That lives in the
 * separate "PartCollection — General Specification" document, which has not
 * been obtained yet (Phase 0 blocked item). These interfaces describe the
 * DATA, not the XML shape — the SOAP client's XML parser (client.ts) is the
 * one place that translates between the two, and is explicitly flagged there
 * as unverified.
 */

export interface CompanyDetails {
  name: string;
  englishName?: string;
  akaName?: string;
  regis: string; // ח.פ. — matches the lookup key
  duns?: string;
  phoneType?: string;
  phoneNumber?: string;
  city?: string;
  street?: string;
  streetNumber?: string;
  zip?: string;
  url?: string;
  email?: string;
}

export interface SicEntry {
  id: string;
  desc: string;
}

// Rank value codes, per table 3's legend, verbatim:
// "1" low-marginal risk, "2" below-average risk, "3" average risk, "4" high risk,
// "NA" unratable entity, "NQ" inactive company, "NB" new entity (above-average risk),
// "-" insufficient data
export type RankCode = "1" | "2" | "3" | "4" | "NA" | "NQ" | "NB" | "-";

export interface Rank {
  trendCode?: string;
  trendDesc?: string;
  generalCode?: string;
  generalDesc?: string;
  rank: RankCode;
  rankDesc?: string;
  prevRank?: string;
  prevRankDesc?: string;
}

export interface MaxCredit {
  maxCreditAmount: number;
  mcDate?: string;
  mcDescription?: string;
}

// The source table's field labels for this component look like a copy-paste
// artifact from the MaxCredit table above it (reusing "MaxCreditAmount"/
// "MCdate" names) — but the component's stated purpose is "up to 6 rating
// explanation reasons" (RatingCommentary, table 5 notes). Modeled here as an
// array of dated reason strings, the closest sensible reading; verify against
// a real response once available.
export interface RatingCommentaryEntry {
  date?: string;
  text: string;
}

// CompanyScore per table 6/7: usually 1–100, but can carry the special string
// codes "NB"/"NQ"/"NA"/"-" instead of a number (same convention as Rank) —
// modeled as string and parsed defensively, never assumed numeric.
export interface ScoreHistoryEntry {
  date: string;
  companyScore: string;
}

export interface ScoreCurrent {
  date?: string;
  companyScore: string;
  sicScore?: string;
}

export interface Employees {
  employeesUpdDate?: string;
  employeeNo?: number;
  employeeTypeCode?: string;
  employeeTypeDescription?: string;
}

// Remark codes relevant to red-flag detection (spec §5.4), per table 15's
// legend on Remark_Code1..4:
//   1  = submitted to legal collection ("מסרו לגבייה משפטית")
//   11 = checks not honored, plural ("צ'קים לא כובדו")
//   12 = check not honored, singular ("צ'ק לא כובד")
//   22 = ceased trade relations due to payment problems
export const RED_FLAG_REMARK_CODES = ["1", "11", "12", "22"] as const;

export interface SuppliersReportEntry {
  dateEntry?: string;
  paymentTypeCode?: string; // "1" punctual .. "3"/"4" in arrears, "5" unpaid — per table 15 legend
  paymentTypeDescription?: string;
  daysArrears?: number;
  bouncingChkSum?: number;
  remarkCode1?: string;
  remarkCode2?: string;
  remarkCode3?: string;
  remarkCode4?: string;
}

export interface FinancingDetailsEntry {
  turnOver?: number; // in thousands, per table 17 notes
  fromYear?: number;
  toYear?: number;
  currencyCode?: string;
  turnOverTypeDescription?: string;
}

// Limited: free text per table 18 — the three known values from spec §5.4
// are "מוגבל" (limited), "לא מוגבל" (not limited), "מוגבל בעבר" (limited in
// the past — treated as at least 🟡, not 🔴, per spec).
export interface BankExtEntry {
  bankName?: string;
  branchName?: string;
  accountNumber?: string;
  limited?: string;
  limitedDate?: string;
  seniorityYears?: number;
}

// LegalStatusCode "0" = active; any other value is a red flag (spec §5.4).
// Values per table 20's legend: 0 active, 1 receivership, 2 liquidation,
// 3 ceased operations, 4 struck off, 5 registering, 6 forming, 7 active under
// liquidator, 8 active in receivership, 9 inactive, 10 being struck off.
export interface LegalStatusExt {
  entityCode?: string;
  entityCodeDescription?: string;
  legalStatusCode: string;
  legalStatusDescription?: string;
  establishYear?: number;
  regis?: string;
  isDuns100?: boolean;
}

export interface OwnerByRegisterEntry {
  ownerIdNum?: string;
  ownerName: string;
  sharesPercent?: number;
  shareTypeDescription?: string;
}

export interface ManagerEntry {
  managerName: string;
  genderDescription?: string;
  titleDescription?: string;
  founderCode?: string;
}

export interface AssetEntry {
  assetDesc?: string;
  chargeTypeDescription?: string;
  dateReport?: string;
  chargeAmount?: string;
  inFavorOf1?: string;
  inFavorOf2?: string;
}

/** The bundle of parsed data for the 15 approved components, for one report. */
export interface DnbComponents {
  companyDetails?: CompanyDetails;
  sic?: SicEntry[];
  rank?: Rank;
  maxCredit?: MaxCredit;
  ratingCommentary?: RatingCommentaryEntry[];
  score?: ScoreHistoryEntry[];
  scoreCurrent?: ScoreCurrent;
  employees?: Employees;
  suppliersReports?: SuppliersReportEntry[];
  financingDetails?: FinancingDetailsEntry[];
  bankExt?: BankExtEntry[];
  legalStatusExt?: LegalStatusExt;
  ownersByRegister?: OwnerByRegisterEntry[];
  managers?: ManagerEntry[];
  assets?: AssetEntry[];
}

/** The 15 approved component codes (spec §5.2), used as the request's component list. */
export const APPROVED_COMPONENTS = [
  "CompanyDetails",
  "Sic",
  "Rank",
  "MaxCredit",
  "RatingCommentary",
  "Score",
  "ScoreCurrent",
  "Employees",
  "SuppliersReports",
  "FinancingDetails",
  "BankExt",
  "LegalStatusExt",
  "OwnersByRegister",
  "Managers",
  "Assets",
] as const;

export type ApprovedComponent = (typeof APPROVED_COMPONENTS)[number];
