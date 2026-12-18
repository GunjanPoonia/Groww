import { config } from "../config";
import { logEvent } from "../logger";
import { detectFactKey, extractFactAnswer } from "./fact-extractor";
import { redactPii } from "./redact";
import { buildPrompt } from "./prompt";
import { keywordScore } from "./scoring";
import type { RetrievalResult, SourceCitation } from "./types";

const forbiddenPatterns: RegExp[] = [
  /\b(?:buy|sell|hold|recommend|suggest|advise|invest\s+in)\b/i,
  /\b(?:best|better|worst|top|compare|compared|versus|vs\.?)\b/i,
  /\b(?:guaranteed|assured|will\s+return|expected\s+return|outperform|profit|loss)\b/i,
  /\b(?:should|would|could)\s+i\b/i,
];

export function splitSentences(value: string): string[] {
  return value
    .split(/(?<=[.!?])\s+(?=[A-Z0-9])/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

function stripLinks(value: string): string {
  return value
    .replace(/\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

const junkPatterns: RegExp[] = [
  /^(mutual funds screener|track funds|compare funds|sip calculator|brokerage calculator|margin calculator|swp calculator|pricing|blog|credit|loan|best |top |nifty|sensex|about us|careers|help & support|products|©)/i,
  /^(a fee payable|an? percentage|tax implication|stamp duty|historic returns|returns and rankings|rank \(|fund house|phone|e-mail|email|website|address|custodian|registrar)/i,
  /\b(see more|would've become|monthly investment|total investment|annualised returns|3y annualised)\b/i,
];

function extractiveBody(question: string, retrieval: RetrievalResult): string {
  if (detectFactKey(question)) {
    return "The configured official sources do not contain that fact for this scheme";
  }

  const candidates = retrieval.chunks
    .flatMap((chunk) => splitSentences(chunk.text))
    .map((sentence) => stripLinks(redactPii(sentence)))
    .filter(
      (sentence) =>
        sentence.length > 30 &&
        sentence.length < 220 &&
        !forbiddenPatterns.some((pattern) => pattern.test(sentence)) &&
        !junkPatterns.some((pattern) => pattern.test(sentence)),
    );

  if (candidates.length === 0) {
    return "The configured official sources do not contain a clearer answer for that question";
  }

  const scored = candidates
    .map((sentence, order) => ({ sentence, order, score: keywordScore(sentence, question) }))
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .slice(0, 2)
    .sort((a, b) => a.order - b.order);

  return scored.map((item) => item.sentence).join(" ");
}

async function callGroq(question: string, retrieval: RetrievalResult, citation: SourceCitation, lastUpdated: string): Promise<string> {
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) {
    logEvent("generation", { event: "groq_skipped", reason: "GROQ_API_KEY not configured; using extractive answer" });
    return extractiveBody(question, retrieval);
  }

  const prompt = buildPrompt(question, retrieval.chunks, citation, lastUpdated);
  try {
    const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: process.env.GROQ_MODEL?.trim() || "openai/gpt-oss-120b",
        messages: [
          { role: "system", content: prompt.system },
          { role: "user", content: prompt.user },
        ],
        temperature: 0,
        max_tokens: 320,
      }),
    });

    if (!response.ok) {
      const detail = (await response.text()).slice(0, 500);
      throw new Error(`Groq request failed (${response.status}): ${detail}`);
    }

    const payload = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = payload.choices?.[0]?.message?.content?.trim();
    if (!content) throw new Error("Groq returned an empty response.");
    return content;
  } catch (error) {
    logEvent("error", {
      event: "groq_failed",
      message: error instanceof Error ? error.message : String(error),
    });
    return extractiveBody(question, retrieval);
  }
}

export function formatWithCitation(body: string, citation: SourceCitation, lastUpdated: string): string {
  const cleaned = stripLinks(redactPii(body));
  let sentences = splitSentences(cleaned);

  if (sentences.some((sentence) => forbiddenPatterns.some((pattern) => pattern.test(sentence)))) {
    sentences = [];
  }

  const content = sentences.slice(0, 2).join(" ").replace(/[.!?]+\s*$/, "");
  const safeContent = content || "The configured official sources do not contain a clearer answer for that question";
  const freshness = `Last updated from sources: ${lastUpdated}.`;

  return `${safeContent} ([${citation.title}](${citation.url})). ${freshness}`;
}

export async function generateAnswer(
  question: string,
  retrieval: RetrievalResult,
  citation: SourceCitation,
  lastUpdated: string,
): Promise<string> {
  const factKey = detectFactKey(question);
  const extracted = extractFactAnswer(question, retrieval);
  const raw =
    extracted ??
    (factKey
      ? "The configured official sources do not contain that fact for this scheme"
      : await callGroq(question, retrieval, citation, lastUpdated));
  const answer = formatWithCitation(raw, citation, lastUpdated);

  logEvent("generation", {
    event: "answer_generated",
    answerSentences: splitSentences(answer).length,
    citationUrl: citation.url,
    classification: "FACTUAL_ANSWERABLE",
  });

  return answer;
}
