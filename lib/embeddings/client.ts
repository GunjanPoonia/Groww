import { spawn } from "node:child_process";
import path from "node:path";
import { config } from "../config";

function normalize(vector: number[]): number[] {
  const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
  if (!Number.isFinite(norm) || norm === 0) return vector;
  return vector.map((value) => value / norm);
}

function extractEmbedding(payload: unknown): number[] {
  const root = payload as Record<string, unknown>;
  let vector: unknown;

  if (Array.isArray(root?.data) && root.data.length > 0) {
    const first = root.data[0] as Record<string, unknown>;
    vector = first?.embedding ?? first?.embeddings ?? first?.vector;
  }
  if (!vector && Array.isArray(root?.embeddings)) vector = root.embeddings[0];
  if (!vector && Array.isArray(root?.vectors)) vector = root.vectors[0];
  if (!vector && Array.isArray(root?.embedding)) vector = root.embedding;
  if (!vector && Array.isArray(root)) vector = root[0];

  if (!Array.isArray(vector) || vector.length === 0 || vector.some((value) => typeof value !== "number")) {
    throw new Error("Embedding endpoint returned an invalid vector.");
  }

  const model = typeof root?.model === "string" ? root.model : "";
  if (model && !model.toLowerCase().includes("minilm")) {
    throw new Error(
      `Embedding endpoint returned model '${model}', expected the configured MiniLM model '${config.embeddingModel}'.`,
    );
  }

  return normalize(vector.map(Number));
}

async function hostedEmbed(text: string): Promise<number[]> {
  const url = config.embeddingApiUrl.replace(/\/+$/, "");
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (config.embeddingApiKey) headers.Authorization = `Bearer ${config.embeddingApiKey}`;

  const requestBody = { model: config.embeddingModel, input: text };
  let response = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify(requestBody),
  });

  if (!response.ok) {
    // Some endpoints require an array input; retry once with the array form.
    response = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify({ model: config.embeddingModel, input: [text] }),
    });
  }

  if (!response.ok) {
    const detail = (await response.text()).slice(0, 500);
    throw new Error(`Embedding endpoint failed (${response.status}): ${detail}`);
  }

  return extractEmbedding(await response.json());
}

function localDevEmbed(text: string): Promise<number[]> {
  if (config.isVercel) {
    throw new Error("EMBEDDING_API_URL must be configured for Vercel query embeddings.");
  }

  const script = path.resolve(process.cwd(), "scripts", "ingest", "embed_query.py");
  const python = process.env.PYTHON_BIN || "python";

  return new Promise((resolve, reject) => {
    const child = spawn(python, [script], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        EMBEDDING_MODEL: config.embeddingModel,
        PYTHONIOENCODING: "utf-8",
        TOKENIZERS_PARALLELISM: "false",
      },
    });

    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(`Local embedder failed (code ${code}): ${stderr.slice(-800)}`));
        return;
      }
      try {
        const parsed = JSON.parse(stdout.trim());
        const vector = Array.isArray(parsed) ? parsed : parsed.embedding;
        if (!Array.isArray(vector) || vector.length === 0 || vector.some((value) => typeof value !== "number")) {
          throw new Error("Local embedder returned an invalid vector.");
        }
        resolve(normalize(vector.map(Number)));
      } catch (error) {
        reject(error);
      }
    });

    // Pass the question via stdin so it never appears in the process argument list.
    child.stdin.end(text);
  });
}

export async function embedQuery(text: string): Promise<number[]> {
  if (!text.trim()) throw new Error("Cannot embed an empty query.");
  return config.embeddingApiUrl ? hostedEmbed(text) : localDevEmbed(text);
}
