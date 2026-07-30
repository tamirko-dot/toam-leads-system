import Anthropic from "@anthropic-ai/sdk";
import { SYSTEM_PROMPT, buildUserPrompt } from "./prompt";
import type { WebResearchCallResult, WebResearchFinding, WebResearchInput, WebResearchRedFlag } from "./types";

export interface WebResearchClient {
  research(input: WebResearchInput, model: string): Promise<WebResearchCallResult>;
}

// Per-million-token pricing for cost_usd logging (skill's cached model
// pricing table) — only models this feature is realistically configured to
// use are listed; anything else falls back to Opus 4.8 pricing (the default
// model) rather than silently logging a $0 cost.
const PRICING_PER_MTOK: Record<string, { input: number; output: number }> = {
  "claude-opus-4-8": { input: 5, output: 25 },
  "claude-sonnet-5": { input: 3, output: 15 },
  "claude-haiku-4-5": { input: 1, output: 5 },
};

function estimateCostUsd(model: string, inputTokens: number, outputTokens: number): number {
  const pricing = PRICING_PER_MTOK[model] ?? PRICING_PER_MTOK["claude-opus-4-8"];
  return (inputTokens / 1_000_000) * pricing.input + (outputTokens / 1_000_000) * pricing.output;
}

interface ParsedAgentOutput {
  general_profile?: unknown;
  notable_findings?: unknown;
  red_flags?: unknown;
}

// The prompt asks for JSON-only with no fence, but models occasionally wrap
// it in ```json anyway — stripped defensively rather than failing the whole
// run over formatting.
function parseAgentJson(text: string): ParsedAgentOutput | null {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end === -1 || end < start) return null;
  try {
    return JSON.parse(candidate.slice(start, end + 1));
  } catch {
    return null;
  }
}

function toFindings(value: unknown): WebResearchFinding[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((v): v is Record<string, unknown> => typeof v === "object" && v !== null)
    .map((v) => ({
      text: typeof v.text === "string" ? v.text : "",
      sourceUrl: typeof v.source_url === "string" ? v.source_url : null,
    }))
    .filter((f) => f.text.length > 0);
}

function toRedFlags(value: unknown): WebResearchRedFlag[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((v): v is Record<string, unknown> => typeof v === "object" && v !== null)
    .map((v) => ({
      description: typeof v.description === "string" ? v.description : "",
      sourceUrl: typeof v.source_url === "string" ? v.source_url : null,
    }))
    .filter((f) => f.description.length > 0);
}

/**
 * Real client — Claude API with the web_search server tool (client's own
 * suggested approach). Web search runs server-side within the request;
 * Claude loops internally up to its default 10-iteration cap. If that cap is
 * hit (stop_reason "pause_turn"), we resume by re-sending the conversation
 * with the paused assistant turn appended, per the documented pattern — not a
 * manual tool-execution loop, since web_search needs no client-side execution.
 */
export class ClaudeWebResearchClient implements WebResearchClient {
  private readonly client: Anthropic;

  constructor(apiKey: string) {
    this.client = new Anthropic({ apiKey });
  }

  async research(input: WebResearchInput, model: string): Promise<WebResearchCallResult> {
    const messages: Anthropic.MessageParam[] = [{ role: "user", content: buildUserPrompt(input) }];
    const MAX_CONTINUATIONS = 3;
    let totalInputTokens = 0;
    let totalOutputTokens = 0;
    let response: Anthropic.Message;

    const requestParams = {
      model,
      max_tokens: 4096,
      system: SYSTEM_PROMPT,
      thinking: { type: "adaptive" as const },
      output_config: { effort: "medium" as const },
      tools: [{ type: "web_search_20260209" as const, name: "web_search" as const, max_uses: 8 }],
    };

    try {
      response = await this.client.messages.create({ ...requestParams, messages });
      totalInputTokens += response.usage.input_tokens;
      totalOutputTokens += response.usage.output_tokens;

      let continuations = 0;
      while (response.stop_reason === "pause_turn" && continuations < MAX_CONTINUATIONS) {
        messages.push({ role: "assistant", content: response.content });
        response = await this.client.messages.create({ ...requestParams, messages });
        totalInputTokens += response.usage.input_tokens;
        totalOutputTokens += response.usage.output_tokens;
        continuations++;
      }
    } catch (err) {
      return {
        status: "failed",
        errorMessage: err instanceof Error ? err.message : String(err),
        model,
        inputTokens: totalInputTokens || undefined,
        outputTokens: totalOutputTokens || undefined,
      };
    }

    if (response.stop_reason === "refusal") {
      return {
        status: "failed",
        errorMessage: "model refused the request",
        model,
        inputTokens: totalInputTokens,
        outputTokens: totalOutputTokens,
        costUsd: estimateCostUsd(model, totalInputTokens, totalOutputTokens),
      };
    }

    const textBlock = [...response.content].reverse().find((b): b is Anthropic.TextBlock => b.type === "text");
    const parsed = textBlock ? parseAgentJson(textBlock.text) : null;

    if (!parsed) {
      return {
        status: "failed",
        errorMessage: "could not parse a JSON result from the model's response",
        model,
        inputTokens: totalInputTokens,
        outputTokens: totalOutputTokens,
        costUsd: estimateCostUsd(model, totalInputTokens, totalOutputTokens),
      };
    }

    return {
      status: "success",
      generalProfile: typeof parsed.general_profile === "string" ? parsed.general_profile : "",
      notableFindings: toFindings(parsed.notable_findings),
      redFlags: toRedFlags(parsed.red_flags),
      model,
      inputTokens: totalInputTokens,
      outputTokens: totalOutputTokens,
      costUsd: estimateCostUsd(model, totalInputTokens, totalOutputTokens),
    };
  }
}

/** Synthetic client for local dev/testing — no network calls, no API key needed. */
export class MockWebResearchClient implements WebResearchClient {
  constructor(private readonly behavior: "success" | "failed" = "success") {}

  async research(input: WebResearchInput, model: string): Promise<WebResearchCallResult> {
    if (this.behavior === "failed") {
      return { status: "failed", errorMessage: "mock failure", model };
    }
    return {
      status: "success",
      generalProfile: `${input.companyName} היא חברה הפועלת בישראל (ח.פ. ${input.registrationNumber}). זהו פרופיל בדיקה (מוק) ולא תוצאה אמיתית של חיפוש רשת.`,
      notableFindings: [{ text: "אזכור בדיקה באתר חדשות מקומי", sourceUrl: "https://example.com/mock-article" }],
      redFlags: [],
      model,
      inputTokens: 500,
      outputTokens: 200,
      costUsd: 0.0075,
    };
  }
}
