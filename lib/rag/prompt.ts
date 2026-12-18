import type { RetrievedChunk, SourceCitation } from "./types";

export type BuiltPrompt = {
  system: string;
  user: string;
};

export function buildPrompt(
  question: string,
  chunks: RetrievedChunk[],
  citation: SourceCitation,
  lastUpdated: string,
): BuiltPrompt {
  const context = chunks
    .map((chunk, index) => `[${index + 1}] ${chunk.text.trim()}`)
    .join("\n\n");

  const system = [
    "You are a facts-only mutual fund FAQ assistant.",
    "Answer only from the CONTEXT below. Never use outside knowledge, guess, compare funds, or make performance claims.",
    "Do not provide investment advice, recommendations, buy/sell/hold guidance, portfolio-fit opinions, or return predictions.",
    "Do not repeat or store personal information.",
    `Use exactly one citation link in markdown format: [${citation.title}](${citation.url}).`,
    "Write at most 3 sentences total.",
    `End with exactly: Last updated from sources: ${lastUpdated}.`,
    "If the context does not contain the answer, say the configured official sources do not contain that fact.",
  ].join(" ");

  const user = [
    `QUESTION: ${question}`,
    "",
    `CONTEXT (source: ${citation.title}):`,
    context || "No retrieved context.",
  ].join("\n");

  return { system, user };
}
