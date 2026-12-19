import type { RetrievalResult } from "./types";

export type FactKey =
  | "expense_ratio"
  | "exit_load"
  | "lock_in"
  | "minimum_sip"
  | "minimum_investment"
  | "riskometer"
  | "benchmark"
  | "fund_manager"
  | "nav";

const factLabels: Array<{ key: FactKey; labels: string[] }> = [
  { key: "minimum_sip", labels: ["minimum sip", "min. sip", "min sip"] },
  { key: "minimum_investment", labels: ["minimum investment", "minimum lumpsum", "min. investment", "min investment"] },
  { key: "expense_ratio", labels: ["expense ratio"] },
  { key: "exit_load", labels: ["exit load"] },
  { key: "lock_in", labels: ["lock-in", "lock in", "locking period"] },
  { key: "riskometer", labels: ["riskometer", "risk level", "risk profile"] },
  { key: "benchmark", labels: ["benchmark"] },
  { key: "fund_manager", labels: ["fund manager", "manager of"] },
  { key: "nav", labels: ["nav", "net asset value"] },
];

function normalize(value: string): string {
  return value
    .replace(/\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function titleCase(value: string): string {
  return value
    .toLowerCase()
    .split(/\s+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

type Extractor = (text: string) => string | null;

const extractors: Record<FactKey, Extractor> = {
  expense_ratio: (text) => {
    const match = text.match(/expense\s+ratio\s*[:=-]?\s*(\d+(?:\.\d+)?\s*%)/i);
    return match ? `Expense ratio: ${normalize(match[1])}.` : null;
  },

  exit_load: (text) => {
    const nil =
      text.match(/exit\s+load\s*[:=-]?\s*(nil|na|n\.a\.?|not applicable)\b/i) ??
      text.match(/exit\s+load[,\s]+stamp\s+duty\s+and\s+tax\s+(nil)\b/i);
    if (nil) return `Exit load: ${normalize(nil[1])}.`;

    const match =
      text.match(
        /exit\s+load\s*(?:of|is|:|-)\s*([0-9][\s\S]{0,160}?)(?=\.(?:\s+[A-Z(]|$)|\s+(?:Investment Objective|Minimum|Lock-?in|Benchmark|Fund Management|Fund manager|Exit load,?\s*stamp|Tax Implication|Stamp Duty|Expense Ratio|Riskometer|NAV)\b|$)/i,
      ) ??
      text.match(
        /exit\s+load[^.\n]{0,40}?(\d+(?:\.\d+)?%[\s\S]{0,160}?)(?=\.(?:\s+[A-Z(]|$)|\s+(?:Investment Objective|Minimum|Lock-?in|Benchmark|Fund Management|Fund manager|Exit load,?\s*stamp|Tax Implication|Stamp Duty|Expense Ratio|Riskometer|NAV)\b|$)/i,
      );
    if (!match) return null;
    const detail = normalize(match[1]).replace(/[.\s]+$/, "").trim();
    return detail ? `Exit load: ${detail}.` : null;
  },

  lock_in: (text) => {
    const match =
      text.match(/lock[-\s]?in(?:\s+period)?\s*(?:[:=-]\s*|\s+is\s+|\s+of\s+)?(\d+\s+(?:years?|months?))/i) ??
      text.match(/(\d+\s+(?:years?|months?))\s+lock[-\s]?in(?:\s+period)?/i);
    return match ? `Lock-in period: ${normalize(match[1])}.` : null;
  },

  minimum_sip: (text) => {
    const match =
      text.match(/minimum\s+sip\s+investment\s+is\s+set\s+to\s+(₹[\d,.]+)/i) ??
      text.match(/min\.\s+for\s+sip\s+(₹[\d,.]+)/i);
    return match ? `Minimum SIP investment: ${normalize(match[1])}.` : null;
  },

  minimum_investment: (text) => {
    const match =
      text.match(/minimum\s+lumpsum\s+investment\s+is\s+(₹[\d,.]+)/i) ??
      text.match(/minimum\s+investment\s+(?:is\s+)?(₹[\d,.]+)/i);
    return match ? `Minimum lumpsum investment: ${normalize(match[1])}.` : null;
  },

  riskometer: (text) => {
    const match = text.match(
      /(?:is\s+)?rated\s+(very\s+high|moderately\s+high|moderate|high|low|very\s+low)\s+risk/i,
    );
    return match ? `Riskometer: ${titleCase(match[1])} risk.` : null;
  },

  benchmark: (text) => {
    const match =
      text.match(/fund\s+benchmark\s+([A-Za-z0-9][A-Za-z0-9 &()+.-]{2,80}?\s+total\s+return\s+index)/i) ??
      text.match(/benchmark\s+([A-Za-z0-9][A-Za-z0-9 &()+.-]{2,80}?\s+total\s+return\s+index)/i);
    return match ? `Benchmark: ${normalize(match[1])}.` : null;
  },

  fund_manager: (text) => {
    const match = text.match(
      /([A-Z][a-z]+(?:\s+[A-Z][a-z]+)+)\s+is\s+the\s+current\s+fund\s+manager\s+of/i,
    );
    return match ? `Fund manager: ${normalize(match[1])}.` : null;
  },

  nav: (text) => {
    const match = text.match(
      /latest\s+nav\s+as\s+of\s+(\d{1,2}\s+[A-Za-z]{3}\s+\d{4})\s+is\s+(₹[\d,.]+)/i,
    );
    return match ? `NAV as of ${normalize(match[1])}: ${normalize(match[2])}.` : null;
  },
};

export function detectFactKey(question: string): FactKey | null {
  const lower = question.toLowerCase();
  return factLabels.find(({ labels }) => labels.some((label) => lower.includes(label)))?.key ?? null;
}

export function extractFactAnswer(question: string, retrieval: RetrievalResult): string | null {
  const factKey = detectFactKey(question);
  if (!factKey) return null;

  const extractor = extractors[factKey];
  for (const chunk of retrieval.chunks) {
    const answer = extractor(normalize(chunk.text));
    if (answer) return answer;
  }
  return null;
}
