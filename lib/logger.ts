import fs from "node:fs";
import path from "node:path";
import { config } from "./config";
import { redactUnknown } from "./rag/redact";

export type LogKind = "retrieval" | "generation" | "error";

export function logEvent(kind: LogKind, event: Record<string, unknown>): void {
  const safe = redactUnknown({ ...event, timestamp: new Date().toISOString() }) as Record<string, unknown>;

  if (config.logPersistence === "file" && !config.isVercel) {
    const directory = path.resolve(
      process.cwd(),
      "data",
      kind === "generation" ? "generation" : "retrieval",
      "logs",
    );
    fs.mkdirSync(directory, { recursive: true });
    const file = path.join(directory, `${new Date().toISOString().slice(0, 10)}.jsonl`);
    fs.appendFileSync(file, `${JSON.stringify({ kind, ...safe })}\n`, "utf8");
  }

  console.log(`[${kind}] ${JSON.stringify(safe)}`);
}
