import { config } from "../config";
import { logEvent } from "../logger";
import type { RetrievedChunk } from "../rag/types";
import { isAllowedUrl } from "../sources";

type ChromaCollection = {
  id?: string;
  name?: string;
};

type ChromaQueryResponse = {
  ids?: unknown;
  documents?: unknown;
  metadatas?: unknown;
  distances?: unknown;
};

export type ChromaWhere = Record<string, string | number | boolean>;

function baseUrl(): string {
  if (config.chromaUrl) return config.chromaUrl.replace(/\/+$/, "");
  return `http://${config.chromaHost}:${config.chromaPort}`;
}

function requestHeaders(): Record<string, string> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (config.chromaApiKey) {
    headers.Authorization = `Bearer ${config.chromaApiKey}`;
    headers["X-Chroma-Token"] = config.chromaApiKey;
  }
  return headers;
}

async function fetchJson(url: string, init?: RequestInit): Promise<{ ok: boolean; status: number; body: unknown }> {
  const response = await fetch(url, { ...init, headers: { ...requestHeaders(), ...(init?.headers ?? {}) } });
  const text = await response.text();
  let body: unknown = {};
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    body = { raw: text.slice(0, 500) };
  }
  return { ok: response.ok, status: response.status, body };
}

function v2DatabasePath(): string {
  const tenant = encodeURIComponent(config.chromaTenant);
  const database = encodeURIComponent(config.chromaDatabase);
  return `/api/v2/tenants/${tenant}/databases/${database}`;
}

function v2CollectionPath(collectionName: string): string {
  return `${v2DatabasePath()}/collections/${encodeURIComponent(collectionName)}`;
}

async function resolveCollection(): Promise<ChromaCollection> {
  const url = `${baseUrl()}${v2CollectionPath(config.chromaCollectionName)}`;
  const result = await fetchJson(url, { method: "GET" });

  if (result.ok) return result.body as ChromaCollection;

  // Compatibility fallback for older hosted Chroma deployments that still expose v1.
  const legacy = await fetchJson(
    `${baseUrl()}/api/v1/collections/${encodeURIComponent(config.chromaCollectionName)}`,
    { method: "GET" },
  );
  if (legacy.ok) return legacy.body as ChromaCollection;

  throw new Error(
    `Chroma collection '${config.chromaCollectionName}' was not found (v2=${result.status}, v1=${legacy.status}).`,
  );
}

function firstList(value: unknown): unknown[] {
  if (Array.isArray(value)) {
    if (value.length === 0) return [];
    return Array.isArray(value[0]) ? (value[0] as unknown[]) : value;
  }
  return [];
}

function metadataValue(value: unknown): string | number | boolean {
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
  if (value === null || value === undefined) return "";
  return String(value);
}

async function runQuery(
  collection: ChromaCollection,
  embedding: number[],
  where?: ChromaWhere,
): Promise<ChromaQueryResponse> {
  const id = collection.id ?? collection.name ?? config.chromaCollectionName;
  const candidateCount = Math.max(config.topK * 20, 80);
  const body = JSON.stringify({
    query_embeddings: [embedding],
    n_results: candidateCount,
    include: ["documents", "metadatas", "distances"],
    ...(where ? { where } : {}),
  });

  const v2Url = `${baseUrl()}${v2DatabasePath()}/collections/${encodeURIComponent(id)}/query`;
  const v2Result = await fetchJson(v2Url, { method: "POST", body });
  if (v2Result.ok) return v2Result.body as ChromaQueryResponse;

  const legacyUrl = `${baseUrl()}/api/v1/collections/${encodeURIComponent(id)}/query`;
  const legacyResult = await fetchJson(legacyUrl, { method: "POST", body });
  if (legacyResult.ok) return legacyResult.body as ChromaQueryResponse;

  throw new Error(
    `Chroma query failed (v2=${v2Result.status}, v1=${legacyResult.status}).`,
  );
}

export async function queryChunks(
  embedding: number[],
  where?: ChromaWhere,
): Promise<RetrievedChunk[]> {
  const collection = await resolveCollection();
  const response = await runQuery(collection, embedding, where);

  const ids = firstList(response.ids);
  const documents = firstList(response.documents);
  const metadatas = firstList(response.metadatas);
  const distances = firstList(response.distances);

  const chunks: RetrievedChunk[] = [];
  for (let index = 0; index < ids.length; index += 1) {
    const metadata = (metadatas[index] ?? {}) as Record<string, unknown>;
    const url = String(metadata.url ?? "");
    const distanceRaw = distances[index];
    const distance = typeof distanceRaw === "number" ? distanceRaw : null;
    const similarity = distance === null ? null : 1 - distance;

    if (!isAllowedUrl(url, config.allowedSourceHosts)) continue;
    if (similarity !== null && similarity < config.minRetrievalSimilarity) continue;

    const safeMetadata: Record<string, string | number | boolean> = {};
    for (const [key, value] of Object.entries(metadata)) {
      safeMetadata[key] = metadataValue(value);
    }

    chunks.push({
      chunkId: String(metadata.chunk_id ?? ids[index] ?? `chunk-${index}`),
      docId: String(metadata.doc_id ?? ""),
      title: String(metadata.title ?? ""),
      url,
      text: String(documents[index] ?? ""),
      distance,
      similarity,
      metadata: safeMetadata,
    });
  }

  logEvent("retrieval", {
    event: "chroma_query",
    collection: config.chromaCollectionName,
    requestedTopK: config.topK,
    returned: chunks.length,
    chunkIds: chunks.map((chunk) => chunk.chunkId),
    minSimilarity: config.minRetrievalSimilarity,
  });

  return chunks;
}
