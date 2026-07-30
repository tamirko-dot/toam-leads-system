import type { ApprovedComponent, DnbComponents } from "./types";

export type DnbCallStatus = "success" | "partial" | "failed" | "not_found";

export interface DnbCallResult {
  status: DnbCallStatus;
  components?: DnbComponents;
  missingComponents?: string[];
  rawResponseXml?: string;
  errorMessage?: string;
}

export interface DnbClient {
  fetchReport(registrationNumber: string, components: readonly ApprovedComponent[]): Promise<DnbCallResult>;
}

/**
 * THE REAL CLIENT — UNVERIFIED. Endpoint, method name, and lookup-by-Regis
 * behavior are confirmed from the official spec docx (see lib/dnb/types.ts
 * header comment). The actual SOAP envelope shape below (element names,
 * nesting, namespace, auth mechanism) is NOT confirmed — it's a best-effort
 * guess at a conventional ASMX SOAP 1.1 call, since the "PartCollection —
 * General Specification" companion document (which has real request/response
 * examples) has not been obtained yet (Phase 0 blocked item #1).
 *
 * Do not treat this as working code. It exists so the rest of the enrichment
 * pipeline (cache, retry, risk engine, emails) can be built and tested now
 * against the DnbClient interface, and so there's a single, clearly-marked
 * place to fix once real examples or sandbox access arrive.
 */
export class SoapDnbClient implements DnbClient {
  constructor(
    private readonly endpoint = "https://dnbws.dundb.co.il/dnbInterOp/dnbProductsWs.asmx",
    private readonly credentials?: { username: string; password: string }
  ) {}

  async fetchReport(registrationNumber: string, components: readonly ApprovedComponent[]): Promise<DnbCallResult> {
    if (!this.credentials) {
      return { status: "failed", errorMessage: "D&B credentials not configured (Phase 0 blocked item)" };
    }

    const envelope = this.buildRequestEnvelope(registrationNumber, components);

    let res: Response;
    try {
      res = await fetch(this.endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "text/xml; charset=utf-8",
          SOAPAction: "http://dundb.co.il/DNBWMOrderReportPartCollection", // UNVERIFIED action URI
        },
        body: envelope,
      });
    } catch (err) {
      return { status: "failed", errorMessage: err instanceof Error ? err.message : String(err) };
    }

    if (!res.ok) {
      return { status: "failed", errorMessage: `HTTP ${res.status}` };
    }

    const xml = await res.text();
    return this.parseResponseEnvelope(xml);
  }

  // UNVERIFIED shape — see class-level comment.
  private buildRequestEnvelope(registrationNumber: string, components: readonly ApprovedComponent[]): string {
    return `<?xml version="1.0" encoding="utf-8"?>
<soap:Envelope xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">
  <soap:Body>
    <DNBWMOrderReportPartCollection xmlns="http://dundb.co.il/">
      <Username>${this.credentials?.username}</Username>
      <Password>${this.credentials?.password}</Password>
      <Regis>${registrationNumber}</Regis>
      <Components>${components.join(",")}</Components>
    </DNBWMOrderReportPartCollection>
  </soap:Body>
</soap:Envelope>`;
  }

  // UNVERIFIED shape — see class-level comment. Real implementation needs a
  // proper XML parser (e.g. fast-xml-parser) once the real response shape is
  // known; deliberately not installed/wired until then to avoid parsing
  // against a guessed schema with a false sense of correctness.
  private parseResponseEnvelope(_xml: string): DnbCallResult {
    return {
      status: "failed",
      errorMessage:
        "SoapDnbClient response parsing is not implemented — wire format unverified pending D&B companion spec / sandbox access",
    };
  }
}

/** Synthetic client for local dev/testing — no network calls. */
export class MockDnbClient implements DnbClient {
  constructor(private readonly behavior: "success" | "not_found" | "failed" | "timeout" = "success") {}

  async fetchReport(registrationNumber: string): Promise<DnbCallResult> {
    if (this.behavior === "not_found") return { status: "not_found" };
    if (this.behavior === "failed") return { status: "failed", errorMessage: "mock failure" };
    if (this.behavior === "timeout") return { status: "failed", errorMessage: "mock timeout" };

    return {
      status: "success",
      rawResponseXml: `<mock registrationNumber="${registrationNumber}" />`,
      components: {
        companyDetails: { name: "חברת בדיקה בע\"מ", regis: registrationNumber, city: "תל אביב" },
        sic: [{ id: "5040", desc: "יבוא ציוד" }],
        rank: { rank: "2", rankDesc: "סיכון נמוך מהממוצע", trendCode: "1", trendDesc: "יציבה" },
        maxCredit: { maxCreditAmount: 500000, mcDescription: "המלצת אשראי" },
        scoreCurrent: { companyScore: "72", sicScore: "68" },
        score: [{ date: "2026-01-01", companyScore: "70" }],
        employees: { employeeNo: 25 },
        suppliersReports: [{ paymentTypeCode: "1", bouncingChkSum: 0 }],
        financingDetails: [{ turnOver: 12000, fromYear: 2025, toYear: 2026, currencyCode: "1" }],
        bankExt: [{ bankName: "בנק הפועלים", limited: "לא מוגבל" }],
        legalStatusExt: { legalStatusCode: "0", legalStatusDescription: "פעילה", establishYear: 2015 },
        ownersByRegister: [{ ownerName: "דוד כהן", sharesPercent: 100 }],
        managers: [{ managerName: "דוד כהן", titleDescription: "מנכ\"ל" }],
        assets: [],
      },
    };
  }
}
