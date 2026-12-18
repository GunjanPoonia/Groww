import { config } from "../config";
import { formatWithCitation } from "./generator";
import type { QueryClassification, SourceCitation } from "./types";

const messages: Record<QueryClassification, string> = {
  PII_RISK:
    "I can’t accept or process personal information such as PAN, Aadhaar, phone numbers, email addresses, OTPs, or account numbers. Please ask a facts-only question without personal data",
  OPINIONATED_ADVICE:
    "I can’t provide investment advice, recommendations, comparisons, or performance predictions. I can share factual details from official public sources",
  OUT_OF_SCOPE:
    "That scheme or request is not in the configured official sources, so I can’t answer it from this corpus",
  FACTUAL_NOT_FOUND:
    "The configured official sources don’t contain that fact, or the question needs a specific scheme. Please specify the scheme or check the source below",
  FACTUAL_ANSWERABLE:
    "The configured official sources do not contain a clearer answer for that question",
};

export function refusalAnswer(classification: QueryClassification, citation: SourceCitation): string {
  return formatWithCitation(messages[classification], citation, config.sourceLastUpdated);
}

export function notFoundAnswer(citation: SourceCitation): string {
  return refusalAnswer("FACTUAL_NOT_FOUND", citation);
}

export function safeFallbackAnswer(citation: SourceCitation): string {
  return refusalAnswer("FACTUAL_ANSWERABLE", citation);
}
