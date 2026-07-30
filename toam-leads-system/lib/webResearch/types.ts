/**
 * Types for the AI web-research agent (client scope update v2.0, 2026-07-23).
 * Company-only research — the contact person's name is input purely to help
 * disambiguate the company in search results, never to build a profile of
 * them as an individual (client's explicit "no personal profiling" rule).
 *
 * Hard rule enforced in application code, not just the prompt: nothing here
 * ever feeds leads.risk_indicator or dnb_reports. redFlagCount is a wholly
 * separate ⚑N signal — see lib/webResearch/service.ts.
 */

export interface WebResearchInput {
  companyName: string;
  registrationNumber: string;
  contactFullName: string;
  companyWebsite?: string;
}

export interface WebResearchFinding {
  text: string;
  sourceUrl: string | null;
}

export interface WebResearchRedFlag {
  description: string;
  sourceUrl: string | null;
}

export type WebResearchCallStatus = "success" | "failed";

export interface WebResearchCallResult {
  status: WebResearchCallStatus;
  generalProfile?: string;
  notableFindings?: WebResearchFinding[];
  redFlags?: WebResearchRedFlag[];
  errorMessage?: string;
  model?: string;
  inputTokens?: number;
  outputTokens?: number;
  costUsd?: number;
}
