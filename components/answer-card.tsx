import type { AskResponse } from "../lib/rag/types";
import { ExternalIcon } from "./icons";

function displayBody(answer: string): string {
  return answer
    .replace(/\[[^\]]+\]\(https?:\/\/[^)]+\)/g, "")
    .replace(/Last updated from sources:\s*[^.]*\.?\s*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

function heading(result: AskResponse): string {
  if (result.refused) return "Safety response";
  if (result.classification === "FACTUAL_NOT_FOUND") return "Not found in configured sources";
  return "Official public extract";
}

export function AnswerCard({ result }: { result: AskResponse }) {
  const body = displayBody(result.answer) || result.answer;

  return (
    <article
      className={`answer-card ${result.refused ? "answer-card-refused" : ""} ${result.classification === "FACTUAL_NOT_FOUND" ? "answer-card-not-found" : ""}`}
      aria-live="polite"
    >
      <header className="answer-header">
        <div className="answer-heading-row">
          <span className="answer-kicker">{heading(result)}</span>
          <div className="answer-badges">
            <span className="badge">{result.classification}</span>
            {result.refused ? <span className="badge badge-warn">Refused</span> : null}
          </div>
        </div>
        <h3 className="answer-title">{result.citation?.title ?? "Official source"}</h3>
      </header>

      <p className="answer-body">{body}</p>

      <footer className="answer-footer">
        {result.citation ? (
          <a className="source-link" href={result.citation.url} target="_blank" rel="noopener noreferrer">
            Source <ExternalIcon />
          </a>
        ) : null}
        <span className="answer-updated">Last updated from sources: {result.lastUpdatedFromSources}</span>
      </footer>
    </article>
  );
}
