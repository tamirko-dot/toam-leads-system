import { describe, expect, it } from "vitest";
import { computeRisk } from "./riskEngine";
import type { DnbComponents } from "./types";

function base(overrides: Partial<DnbComponents> = {}): DnbComponents {
  return {
    rank: { rank: "1" },
    scoreCurrent: { companyScore: "80" },
    ...overrides,
  };
}

describe("computeRisk — spec §5.3 tiers, no red flags", () => {
  it("Rank 1 -> green", () => {
    expect(computeRisk(base({ rank: { rank: "1" } })).indicator).toBe("green");
  });
  it("Rank 2 -> green", () => {
    expect(computeRisk(base({ rank: { rank: "2" } })).indicator).toBe("green");
  });
  it("Rank 3 -> yellow", () => {
    expect(computeRisk(base({ rank: { rank: "3" }, scoreCurrent: { companyScore: "80" } })).indicator).toBe("yellow");
  });
  it("Rank 4 -> red", () => {
    expect(computeRisk(base({ rank: { rank: "4" } })).indicator).toBe("red");
  });
  it("Rank NB (new entity) -> red", () => {
    expect(computeRisk(base({ rank: { rank: "NB" } })).indicator).toBe("red");
  });
  it("Rank NA -> gray (unratable)", () => {
    expect(computeRisk(base({ rank: { rank: "NA" }, scoreCurrent: { companyScore: "80" } })).indicator).toBe("gray");
  });
  it("Score 60 (>=53), no rank -> green", () => {
    expect(computeRisk(base({ rank: undefined, scoreCurrent: { companyScore: "60" } })).indicator).toBe("green");
  });
  it("Score 30 (16-52) -> yellow", () => {
    expect(computeRisk(base({ rank: undefined, scoreCurrent: { companyScore: "30" } })).indicator).toBe("yellow");
  });
  it("Score 10 (1-15) -> red", () => {
    expect(computeRisk(base({ rank: undefined, scoreCurrent: { companyScore: "10" } })).indicator).toBe("red");
  });
  it("spec example: score 60 on a DECLINING trend is floored at yellow, unlike a stable 60", () => {
    // Hebrew spec §5.2: "חברה עם ציון 60 בירידה ≠ ציון 60 יציב" — uses D&B's
    // own TrendCode field on the Rank component (table 3 legend: 3 = declining).
    const declining = computeRisk(
      base({ rank: { rank: "1", trendCode: "3" }, scoreCurrent: { companyScore: "60" } })
    );
    const stable = computeRisk(base({ rank: { rank: "1", trendCode: "1" }, scoreCurrent: { companyScore: "60" } }));
    expect(declining.indicator).toBe("yellow");
    expect(stable.indicator).toBe("green");
  });
});

describe("computeRisk — Rank/Score disagreement takes the worse of the two", () => {
  it("Rank says green, Score says red -> red wins (conservative default)", () => {
    expect(computeRisk(base({ rank: { rank: "1" }, scoreCurrent: { companyScore: "5" } })).indicator).toBe("red");
  });
  it("Rank says red, Score says green -> red wins", () => {
    expect(computeRisk(base({ rank: { rank: "4" }, scoreCurrent: { companyScore: "90" } })).indicator).toBe("red");
  });
});

describe("computeRisk — red flags override tier (spec §5.4)", () => {
  it("non-zero LegalStatusCode forces red even with Rank 1", () => {
    const result = computeRisk(
      base({
        rank: { rank: "1" },
        legalStatusExt: { legalStatusCode: "2", legalStatusDescription: "בפירוק" },
      })
    );
    expect(result.indicator).toBe("red");
    expect(result.redFlags.map((f) => f.code)).toContain("legal_status");
  });

  it("bank account Limited='מוגבל' forces red", () => {
    const result = computeRisk(base({ bankExt: [{ limited: "מוגבל", bankName: "בנק לאומי" }] }));
    expect(result.indicator).toBe("red");
    expect(result.redFlags.map((f) => f.code)).toContain("bank_limited");
  });

  it("bank account 'מוגבל בעבר' floors at yellow, does not force red", () => {
    const result = computeRisk(base({ rank: { rank: "1" }, bankExt: [{ limited: "מוגבל בעבר" }] }));
    expect(result.indicator).toBe("yellow");
    expect(result.redFlags.map((f) => f.code)).toContain("bank_limited_past");
  });

  it("bounced checks (BouncingChkSum > 0) forces red", () => {
    const result = computeRisk(base({ suppliersReports: [{ bouncingChkSum: 5000 }] }));
    expect(result.indicator).toBe("red");
    expect(result.redFlags.map((f) => f.code)).toContain("bounced_checks_or_arrears");
  });

  it("problem remark code 11 ('checks not honored') forces red even with clean Rank", () => {
    const result = computeRisk(base({ rank: { rank: "1" }, suppliersReports: [{ remarkCode1: "11" }] }));
    expect(result.indicator).toBe("red");
  });

  it("unrelated remark code does NOT force red", () => {
    const result = computeRisk(base({ rank: { rank: "1" }, suppliersReports: [{ remarkCode1: "9" }] }));
    expect(result.indicator).toBe("green");
  });

  it("material payment arrears (code 3/4 + days>0) forces red", () => {
    const result = computeRisk(base({ suppliersReports: [{ paymentTypeCode: "3", daysArrears: 45 }] }));
    expect(result.indicator).toBe("red");
  });

  it("turnover mismatch (order of magnitude) floors at yellow", () => {
    const result = computeRisk(
      base({ rank: { rank: "1" }, financingDetails: [{ turnOver: 100 }] }), // 100 thousand = 100,000 ILS reported
      "over_100m" // declared >100M ILS — 1000x mismatch
    );
    expect(result.indicator).toBe("yellow");
    expect(result.redFlags.map((f) => f.code)).toContain("turnover_mismatch");
  });

  it("turnover within same order of magnitude is NOT flagged", () => {
    const result = computeRisk(
      base({ rank: { rank: "1" }, financingDetails: [{ turnOver: 15000 }] }), // 15,000 thousand = 15M ILS
      "5_20m"
    );
    expect(result.indicator).toBe("green");
    expect(result.redFlags).toHaveLength(0);
  });
});

describe("computeRisk — missing/unrated data defaults to gray, never a silent green", () => {
  it("no rank, no score -> gray", () => {
    expect(computeRisk({}).indicator).toBe("gray");
  });
});
