import { RED_FLAG_REMARK_CODES, type DnbComponents } from "./types";

export type RiskIndicator = "green" | "yellow" | "red" | "gray";

export interface RedFlag {
  code:
    | "legal_status"
    | "bank_limited"
    | "bank_limited_past"
    | "bounced_checks_or_arrears"
    | "turnover_mismatch";
  description: string;
}

export interface RiskResult {
  indicator: RiskIndicator;
  redFlags: RedFlag[];
}

const SEVERITY: Record<RiskIndicator, number> = { gray: 0, green: 1, yellow: 2, red: 3 };
function worse(a: RiskIndicator, b: RiskIndicator): RiskIndicator {
  return SEVERITY[a] >= SEVERITY[b] ? a : b;
}

// Spec §5.3: Rank is the primary indicator, CompanyScore the secondary one.
// The spec phrases the thresholds as independent "OR" conditions on the same
// tier without saying what happens if the two disagree (e.g. Rank says
// low-risk but Score says high-risk) — since D&B's own Rank is partly
// derived from Score, disagreement should be rare, but when it happens this
// takes the MORE CONSERVATIVE (worse) of the two reads, on the same
// reasoning as red flags: a credit-risk system should default to caution,
// not leniency, on ambiguous signals. Flagged in Phase 0 as pending
// underwriter sign-off (phase0-requirements-checklist.md item 12) — this
// precedence rule should be confirmed alongside the thresholds themselves.
function rankToIndicator(rank: string | undefined): RiskIndicator {
  switch (rank) {
    case "1":
    case "2":
      return "green";
    case "3":
      return "yellow";
    case "4":
    case "NB":
      return "red";
    case "NA":
    case "NQ":
    case "-":
      return "gray";
    default:
      return "gray"; // unrecognized/missing value — treat as "can't rate", not a silent green
  }
}

export interface RiskThresholds {
  score_green_min: number;
  score_yellow_min: number;
}

export const DEFAULT_RISK_THRESHOLDS: RiskThresholds = { score_green_min: 53, score_yellow_min: 16 };

function scoreToIndicator(scoreValue: string | undefined, thresholds: RiskThresholds): RiskIndicator {
  if (!scoreValue) return "gray";
  if (["NB", "NQ", "NA", "-"].includes(scoreValue)) return "gray";
  const n = Number(scoreValue);
  if (Number.isNaN(n)) return "gray";
  if (n >= thresholds.score_green_min) return "green";
  if (n >= thresholds.score_yellow_min) return "yellow";
  return "red";
}

function detectRedFlags(components: DnbComponents, declaredAnnualRevenueRange?: string): RedFlag[] {
  const flags: RedFlag[] = [];

  const legal = components.legalStatusExt;
  if (legal && legal.legalStatusCode !== "0") {
    flags.push({
      code: "legal_status",
      description: `סטטוס משפטי חריג: ${legal.legalStatusDescription ?? legal.legalStatusCode}`,
    });
  }

  for (const bank of components.bankExt ?? []) {
    if (bank.limited === "מוגבל") {
      flags.push({ code: "bank_limited", description: `חשבון בנק מוגבל (${bank.bankName ?? ""})` });
    } else if (bank.limited === "מוגבל בעבר") {
      flags.push({ code: "bank_limited_past", description: `חשבון בנק מוגבל בעבר (${bank.bankName ?? ""})` });
    }
  }

  for (const report of components.suppliersReports ?? []) {
    const hasBouncedChecks = (report.bouncingChkSum ?? 0) > 0;
    const hasProblemRemark = [report.remarkCode1, report.remarkCode2, report.remarkCode3, report.remarkCode4].some(
      (code) => code && (RED_FLAG_REMARK_CODES as readonly string[]).includes(code)
    );
    // PaymentType codes 3/4 = in arrears / usually in arrears (table 15 legend)
    const hasMaterialArrears =
      (report.paymentTypeCode === "3" || report.paymentTypeCode === "4") && (report.daysArrears ?? 0) > 0;

    if (hasBouncedChecks || hasProblemRemark || hasMaterialArrears) {
      flags.push({
        code: "bounced_checks_or_arrears",
        description: hasBouncedChecks
          ? `צ'קים חוזרים בסך ${report.bouncingChkSum}`
          : hasMaterialArrears
            ? `פיגור תשלומים של ${report.daysArrears} ימים`
            : "הערת ספק בעייתית (גבייה משפטית / צ'קים לא כובדו / הפסקת קשרי מסחר)",
      });
    }
  }

  if (declaredAnnualRevenueRange && components.financingDetails?.length) {
    const mismatch = detectTurnoverMismatch(declaredAnnualRevenueRange, components.financingDetails);
    if (mismatch) {
      flags.push({
        code: "turnover_mismatch",
        description: "אי-התאמה מהותית בין המחזור המוצהר בטופס לנתוני D&B",
      });
    }
  }

  return flags;
}

const REVENUE_RANGE_MIDPOINT_ILS: Record<string, number> = {
  up_to_5m: 2_500_000,
  "5_20m": 12_500_000,
  "20_100m": 60_000_000,
  over_100m: 150_000_000,
};

// "Order of magnitude discrepancy" (spec §5.4 point 4) — flagged when the
// D&B-reported turnover and the client's declared bracket differ by 10x or
// more in either direction. FinancingDetails.turnOver is in thousands (table
// 17 notes), hence the *1000.
function detectTurnoverMismatch(declaredRange: string, entries: DnbComponents["financingDetails"]): boolean {
  const declaredMidpoint = REVENUE_RANGE_MIDPOINT_ILS[declaredRange];
  if (!declaredMidpoint || !entries || entries.length === 0) return false;
  const reportedTurnover = entries[0].turnOver;
  if (!reportedTurnover) return false;
  const reportedIls = reportedTurnover * 1000;
  const ratio = reportedIls / declaredMidpoint;
  return ratio >= 10 || ratio <= 0.1;
}

/**
 * Computes the risk indicator (spec §5.3) and red flags (spec §5.4) for a
 * report. Pure function — no I/O — so it's fully unit-testable without any
 * live D&B connectivity, independent of whether the SOAP client itself has
 * been verified yet.
 */
export function computeRisk(
  components: DnbComponents,
  declaredAnnualRevenueRange?: string,
  thresholds: RiskThresholds = DEFAULT_RISK_THRESHOLDS
): RiskResult {
  const redFlags = detectRedFlags(components, declaredAnnualRevenueRange);

  if (redFlags.some((f) => f.code === "legal_status" || f.code === "bank_limited" || f.code === "bounced_checks_or_arrears")) {
    return { indicator: "red", redFlags };
  }

  // Rank = NA/NQ/"-" is D&B explicitly saying "this entity can't be rated"
  // (spec §5.3: "דורש בדיקה ידנית") — that is itself the signal, not a gap
  // for a decent Score to silently paper over. Only when Rank is genuinely
  // ABSENT (component not returned) does Score get to stand on its own.
  const explicitlyUnratable = components.rank?.rank !== undefined && rankToIndicator(components.rank.rank) === "gray";

  let indicator: RiskIndicator;
  if (explicitlyUnratable) {
    indicator = "gray";
  } else if (components.rank) {
    indicator = worse(rankToIndicator(components.rank.rank), scoreToIndicator(components.scoreCurrent?.companyScore, thresholds));
  } else {
    indicator = scoreToIndicator(components.scoreCurrent?.companyScore, thresholds);
  }

  // A "past-limited bank account" or turnover mismatch alone floors the
  // result at yellow (spec §5.4 points 2 and 4: "לפחות 🟡"), without forcing
  // red the way the other flags do.
  if (redFlags.some((f) => f.code === "bank_limited_past" || f.code === "turnover_mismatch")) {
    indicator = worse(indicator, "yellow");
  }

  // Spec §5.2 explicitly calls out that a score is not meaningful in
  // isolation: "a company with score 60 declining ≠ score 60 stable". D&B's
  // Rank component carries an official trend code (table 3 legend: 1=stable,
  // 2=rising, 3=declining) — an otherwise-clean green read on a declining
  // trend is floored at yellow, rather than silently reported as fully clean.
  if (components.rank?.trendCode === "3" && indicator === "green") {
    indicator = "yellow";
  }

  return { indicator, redFlags };
}
