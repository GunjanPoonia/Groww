import { config } from "./config";
import { containsPii, redactPii } from "./rag/redact";
import type { QueryClassification } from "./rag/types";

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

const competitorAmcs = [
  "sbi",
  "icici",
  "axis",
  "kotak",
  "mirae",
  "aditya birla",
  "nippon",
  "tata",
  "dsp",
  "franklin",
  "invesco",
  "pgim",
  "union",
  "canara",
  "idfc",
  "quant",
  "shriram",
  "edelweiss",
  "motilal",
  "l&t",
  "hsbc",
  "principal",
  "sundaram",
];

const schemeTokens = [
  "hdfc",
  "mid cap",
  "large cap",
  "flexi cap",
  "elss",
  "tax saver",
  "amc",
  "mutual fund",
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

  if (lower.length > 0 && competitorAmcs.some((amc) => lower.includes(amc))) {
    return {
      classification: "OUT_OF_SCOPE",
      safeQuestion,
      refused: true,
      needsClarification: false,
      reason: "Requested AMC is not present in the configured official source set.",
    };
  }

  const mentionsScheme = schemeTokens.some((token) => lower.includes(token));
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
