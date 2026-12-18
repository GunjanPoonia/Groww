import fs from "node:fs";
import path from "node:path";

function loadDotEnv(): void {
  const envPath = path.resolve(process.cwd(), ".env");
  if (!fs.existsSync(envPath)) return;

  const content = fs.readFileSync(envPath, "utf8");
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;

    const separator = trimmed.indexOf("=");
    const key = trimmed.slice(0, separator).trim();
    const value = trimmed.slice(separator + 1).trim().replace(/^["']|["']$/g, "");
    if (key && process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

loadDotEnv();

function env(name: string, fallback = ""): string {
  const value = process.env[name];
  return value === undefined || value === "" ? fallback : value;
}

function envInt(name: string, fallback: number): number {
  const parsed = Number.parseInt(env(name, String(fallback)), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export type AppConfig = {
  vectorDb: "chroma";
  chromaUrl: string;
  chromaHost: string;
  chromaPort: string;
  chromaTenant: string;
  chromaDatabase: string;
  chromaCollectionName: string;
  chromaApiKey: string;
  embeddingModel: string;
  embeddingApiUrl: string;
  embeddingApiKey: string;
  topK: number;
  minRetrievalSimilarity: number;
  maxQuestionLength: number;
  allowedSourceHosts: string[];
  sourceLastUpdated: string;
  logPersistence: "console" | "file";
  isVercel: boolean;
};

const vectorDb = env("VECTOR_DB", "chroma").toLowerCase();
if (vectorDb !== "chroma") {
  throw new Error(`Unsupported VECTOR_DB value: ${vectorDb}. This implementation supports 'chroma'.`);
}

function parseNumber(value: string, fallback: number): number {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export const config: AppConfig = {
  vectorDb: "chroma",
  chromaUrl: env("CHROMA_URL"),
  chromaHost: env("CHROMA_HOST", "127.0.0.1"),
  chromaPort: env("CHROMA_PORT", "8000"),
  chromaTenant: env("CHROMA_TENANT", "default_tenant"),
  chromaDatabase: env("CHROMA_DATABASE", "default_database"),
  chromaCollectionName: env("CHROMA_COLLECTION_NAME", "mf_faq"),
  chromaApiKey: env("CHROMA_API_KEY"),
  embeddingModel: env("EMBEDDING_MODEL", "sentence-transformers/all-MiniLM-L6-v2"),
  embeddingApiUrl: env("EMBEDDING_API_URL"),
  embeddingApiKey: env("EMBEDDING_API_KEY"),
  topK: envInt("TOP_K", 4),
  minRetrievalSimilarity: parseNumber(env("MIN_RETRIEVAL_SIMILARITY", "0"), 0),
  maxQuestionLength: envInt("MAX_QUESTION_LENGTH", 500),
  allowedSourceHosts: env("ALLOWED_SOURCE_HOSTS", "groww.in,amfiindia.com,sebi.gov.in,hdfcfund.com")
    .split(",")
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean),
  sourceLastUpdated: env("SOURCE_LAST_UPDATED", "2026-12-17"),
  logPersistence: env("LOG_PERSISTENCE", "console").toLowerCase() === "file" ? "file" : "console",
  isVercel: env("VERCEL", "").toLowerCase() === "1" || env("VERCEL_ENV", "").length > 0,
};

export function getConfig(): AppConfig {
  return config;
}
