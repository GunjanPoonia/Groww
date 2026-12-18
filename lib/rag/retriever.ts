import { embedQuery } from "../embeddings/client";
import { config } from "../config";
import { logEvent } from "../logger";
import { canonicalUrl, sources, type SourceConfig } from "../sources";
import { keywordScore } from "./scoring";
import type { RetrievedChunk, RetrievalResult, SourceCitation } from "./types";
import { queryChunks } from "../vector/chroma";

const ignoredTitleWords = new Set([
  "fund", "direct", "growth", "plan", "hdfc", "mutual", "scheme", "overview", "the",
]);

function normalizeMatchText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function exactSourceFromQuestion(question: string): SourceConfig | null {
  const normalizedQuestion = ` ${normalizeMatchText(question)} `;
  return (
    sources
      .filter((source) => source.category === "scheme" && source.enabled)
      .map((source) => ({ source, title: normalizeMatchText(source.title) }))
      .filter(({ title }) => title.length > 0 && normalizedQuestion.includes(` ${title} `))
      .sort((a, b) => b.title.length - a.title.length)[0]?.source ?? null
  );
}

function schemeMatchScore(question: string, title: string): number {
  const lowerQuestion = question.toLowerCase();
  return title
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((word) => word.length > 2 && !ignoredTitleWords.has(word))
    .reduce((score, word) => score + (lowerQuestion.includes(word) ? 1 : 0), 0);
}

function preferNamedScheme(
  question: string,
  chunks: RetrievedChunk[],
  exactSource: SourceConfig | null,
): RetrievedChunk[] {
  if (exactSource) {
    const targetUrl = canonicalUrl(exactSource.url);
    const preferred = chunks.filter((chunk) => canonicalUrl(chunk.url) === targetUrl);
    if (preferred.length > 0) return preferred;
  }

  const scores = sources.map((source) => ({
    url: canonicalUrl(source.url),
    score: schemeMatchScore(question, source.title),
  }));
  const bestScore = Math.max(0, ...scores.map((item) => item.score));
  if (bestScore === 0) return chunks;

  const preferredUrls = new Set(
    scores.filter((item) => item.score === bestScore).map((item) => item.url),
  );
  const preferred = chunks.filter((chunk) => preferredUrls.has(canonicalUrl(chunk.url)));
  return preferred.length > 0 ? preferred : chunks;
}

function rerankByQuestion(question: string, chunks: RetrievedChunk[]): RetrievedChunk[] {
  return [...chunks]
    .map((chunk) => ({
      chunk,
      score: keywordScore(chunk.text, question) + (chunk.similarity ?? 0) * 2,
    }))
    .sort((a, b) => b.score - a.score || (b.chunk.similarity ?? 0) - (a.chunk.similarity ?? 0))
    .map((item) => item.chunk);
}

export async function retrieve(question: string): Promise<RetrievalResult> {
  const embedding = await embedQuery(question);
  const exactSource = exactSourceFromQuestion(question);
  let allChunks: RetrievedChunk[] = [];

  if (exactSource) {
    try {
      allChunks = await queryChunks(embedding, { doc_id: exactSource.id });
    } catch (error) {
      logEvent("retrieval", {
        event: "filtered_query_failed",
        docId: exactSource.id,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  if (allChunks.length === 0) {
    allChunks = await queryChunks(embedding);
  }

  const chunks = preferNamedScheme(question, rerankByQuestion(question, allChunks), exactSource);

  let selectedSource: SourceCitation | null = null;
  let selectedChunks: RetrievedChunk[] = [];

  if (chunks.length > 0) {
    const best = chunks[0];
    selectedSource = { title: best.title, url: best.url };
    const bestUrl = canonicalUrl(best.url);
    selectedChunks = chunks
      .filter((chunk) => canonicalUrl(chunk.url) === bestUrl)
      .slice(0, config.topK);
  }

  const result: RetrievalResult = {
    question,
    chunks: selectedChunks,
    selectedSource,
    embeddingModel: config.embeddingModel,
    collectionName: config.chromaCollectionName,
    retrievedAt: new Date().toISOString(),
  };

  logEvent("retrieval", {
    event: "retrieve_complete",
    questionLength: question.length,
    embeddingModel: config.embeddingModel,
    collection: config.chromaCollectionName,
    selectedSource,
    chunkCount: selectedChunks.length,
    chunkIds: selectedChunks.map((chunk) => chunk.chunkId),
    topSimilarity: selectedChunks[0]?.similarity ?? null,
  });

  return result;
}
