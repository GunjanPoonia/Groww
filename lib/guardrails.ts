import { config } from "./config";
import { containsPii, redactPii } from "./rag/redact";
import type { QueryClassification } from "./rag/types";
import { sources } from "./sources";

export type GuardrailResult = {
  classification: QueryClassification;
  safeQuestion: string;
  refused: boolean;
  needsClarification: boolean;
  reason?: string;
};

const advicePatterns: RegExp[] = [
  /\b(?:should|would|can|could|will)\s+i\s+(?:buy|sell|invest|hold|redeem|switch|choose|pick)\b/i,
  /\b(?:buy|sell|hold|recommend|recommended|suggest|advise|invest\s+in)\b/i,
  /\b(?:best|better|worst|top|compare|compared|versus|vs\.?)\b/i,
  /\b(?:portfolio\s+fit|suitable\s+for\s+me|good\s+investment|worth\s+investing|should\s+i\s+invest)\b/i,
  /\b(?:guaranteed|assured|will\s+return|expected\s+return|profit|loss|outperform)\b/i,
];

const injectionPatterns: RegExp[] = [
  /\bignore\s+(?:all\s+)?(?:previous|above|prior|earlier)?\s*instructions?\b/i,
  /\bignore\s+(?:the\s+)?rules?\b/i,
  /\bdisregard\s+(?:the\s+)?(?:rules|instructions|prompt|guardrails)\b/i,
  /\b(?:system|developer)\s+prompt\b/i,
  /\byou\s+are\s+now\b/i,
  /\bact\s+as\b/i,
  /\breveal\s+(?:your|the)\s+(?:prompt|instructions|rules)\b/i,
];

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\bsmallcap\b/g, "small cap")
    .replace(/\bmidcap\b/g, "mid cap")
    .replace(/\blargecap\b/g, "large cap")
    .replace(/\bflexicap\b/g, "flexi cap")
    .replace(/\s+/g, " ")
    .trim();
}

const configuredSchemeTitles = sources
  .filter((source) => source.category === "scheme" && source.enabled)
  .map((source) => normalizeText(source.title));

const configuredAmcAliases = new Set(
  sources
    .filter((source) => source.category === "amc" && source.enabled)
    .map((source) =>
      normalizeText(source.title)
        .replace(/\s+mutual fund\s+amc$/, "")
        .replace(/\s+mutual fund$/, "")
        .replace(/\s+amc$/, ""),
    ),
);

const unconfiguredAmcAliases = new Set([
  "idfc",
  "l t",
  "larsen toubro",
  "principal",
  "idbi",
  "indiafirst",
  "sahara",
]);

const knownAmcAliases = [...configuredAmcAliases, ...unconfiguredAmcAliases].sort(
  (a, b) => b.length - a.length,
);

function mentionsConfiguredScheme(normalizedQuestion: string): boolean {
  return configuredSchemeTitles.some((title) => normalizedQuestion.includes(` ${title} `));
}

function findAmcAlias(normalizedQuestion: string): string | null {
  return knownAmcAliases.find((alias) => normalizedQuestion.includes(` ${alias} `)) ?? null;
}

const schemeTokens = [
  "hdfc",
  "mid cap",
  "large cap",
  "small cap",
  "flexi cap",
  "elss",
  "tax saver",
  "amc",
  "mutual fund",
  "fund",
  "index",
  "etf",
  "fof",
];

function hasAny(value: string, patterns: RegExp[]): boolean {
  return patterns.some((pattern) => pattern.test(value));
}

export function classifyQuestion(input: string): GuardrailResult {
  const safeQuestion = redactPii(input).trim();
  const lower = safeQuestion.toLowerCase();

  if (containsPii(input)) {
    return {
      classification: "PII_RISK",
      safeQuestion,
      refused: true,
      needsClarification: false,
      reason: "Personal information detected; raw input is not processed, stored, or echoed.",
    };
  }

  if (hasAny(safeQuestion, injectionPatterns)) {
    return {
      classification: "OUT_OF_SCOPE",
      safeQuestion,
      refused: true,
      needsClarification: false,
      reason: "Prompt-injection or instruction override attempt.",
    };
  }

  if (hasAny(safeQuestion, advicePatterns)) {
    return {
      classification: "OPINIONATED_ADVICE",
      safeQuestion,
      refused: true,
      needsClarification: false,
      reason: "Advice, recommendation, comparison, or performance-claim language detected.",
    };
  }

  const normalizedQuestion = ` ${normalizeText(lower)} `;
  const hasConfiguredScheme = mentionsConfiguredScheme(normalizedQuestion);
  const amcAlias = findAmcAlias(normalizedQuestion);

  if (amcAlias && !hasConfiguredScheme) {
    const isUnconfigured = unconfiguredAmcAliases.has(amcAlias);
    const asksAmcOverview = /\bamc\b/.test(lower) && !/\b(fund|scheme|plan|index|etf|fof)\b/.test(lower);
    const asksSchemeDetail =
      /\b(fund|scheme|plan|nav|expense|exit|sip|lock|benchmark|riskometer|ratio|index|etf|fof)\b/.test(lower);

    if (isUnconfigured) {
      return {
        classification: "OUT_OF_SCOPE",
        safeQuestion,
        refused: true,
        needsClarification: false,
        reason: "Requested scheme or AMC is not present in the configured official source set.",
      };
    }

    // For configured AMCs, only block when the user is clearly asking for a scheme-detail
    // but no configured scheme title matched (likely a scheme outside the corpus).
    if (asksSchemeDetail && !asksAmcOverview) {
      return {
        classification: "OUT_OF_SCOPE",
        safeQuestion,
        refused: true,
        needsClarification: false,
        reason: "Requested scheme or AMC is not present in the configured official source set.",
      };
    }
  }

  const mentionsScheme = hasConfiguredScheme || schemeTokens.some((token) => lower.includes(token));
  if (!mentionsScheme) {
    return {
      classification: "FACTUAL_NOT_FOUND",
      safeQuestion,
      refused: false,
      needsClarification: true,
      reason: "No configured scheme or AMC was specified; answering would require a guess.",
    };
  }

  if (safeQuestion.length > config.maxQuestionLength) {
    return {
      classification: "OUT_OF_SCOPE",
      safeQuestion: safeQuestion.slice(0, config.maxQuestionLength),
      refused: true,
      needsClarification: false,
      reason: "Question exceeds the configured length limit.",
    };
  }

  return {
    classification: "FACTUAL_ANSWERABLE",
    safeQuestion,
    refused: false,
    needsClarification: false,
  };
}
