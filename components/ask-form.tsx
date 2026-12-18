"use client";

import { useRef, useState } from "react";
import type { AskResponse } from "../lib/rag/types";
import type { SourceConfig } from "../lib/sources";
import { AnswerCard } from "./answer-card";
import { ExampleQuestions } from "./example-questions";
import { BookIcon, CloseIcon, SearchIcon } from "./icons";
import { SchemeBrowser } from "./scheme-browser";

type View = "empty" | "loading" | "answer" | "error";

export function AskForm({ schemes }: { schemes: SourceConfig[] }) {
  const [question, setQuestion] = useState("");
  const [result, setResult] = useState<AskResponse | null>(null);
  const [error, setError] = useState("");
  const [view, setView] = useState<View>("empty");
  const inputRef = useRef<HTMLInputElement>(null);

  async function runQuery(rawQuestion: string): Promise<void> {
    const trimmed = rawQuestion.trim();
    if (!trimmed) {
      setError("Please enter a question.");
      setResult(null);
      setView("error");
      return;
    }

    setView("loading");
    setError("");
    setResult(null);

    try {
      const response = await fetch("/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: trimmed }),
      });
      const payload = (await response.json()) as AskResponse & { error?: string };
      if (!response.ok) {
        throw new Error(payload.error || `Request failed with status ${response.status}.`);
      }
      setResult(payload);
      setView("answer");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Something went wrong. Please try again.");
      setView("error");
    }
  }

  function clearQuestion(): void {
    setQuestion("");
    setResult(null);
    setError("");
    setView("empty");
    inputRef.current?.focus();
  }

  function selectScheme(title: string): void {
    setQuestion(`What is the exit load of ${title}?`);
    setResult(null);
    setError("");
    setView("empty");
    inputRef.current?.focus();
  }

  return (
    <>
      <ExampleQuestions
        onSelect={(value) => {
          setQuestion(value);
          void runQuery(value);
        }}
      />

      <SchemeBrowser schemes={schemes} onSelect={selectScheme} />

      <section aria-label="Ask a mutual fund question" className="ask-section">
        <form
          className="ask-form"
          onSubmit={(event) => {
            event.preventDefault();
            void runQuery(question);
          }}
        >
          <label className="input-shell">
            <span className="sr-only">Ask about mutual fund scheme facts</span>
            <span className="input-icon"><SearchIcon /></span>
            <input
              ref={inputRef}
              id="question"
              name="question"
              type="text"
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              placeholder="Ask about expense ratio, exit load, minimum SIP, lock-in, riskometer, benchmark…"
              maxLength={500}
              autoComplete="off"
              list="supported-schemes"
            />
            {question.length > 0 ? (
              <button type="button" className="clear-button" aria-label="Clear question" onClick={clearQuestion}>
                <CloseIcon />
              </button>
            ) : null}
          </label>
          <datalist id="supported-schemes">
            {schemes.map((scheme) => (
              <option key={scheme.id} value={scheme.title} />
            ))}
          </datalist>
          <button className="ask-button" type="submit" disabled={view === "loading"}>
            {view === "loading" ? "Asking…" : "Ask"}
          </button>
        </form>
      </section>

      <section className="answer-area" aria-live="polite" aria-busy={view === "loading"}>
        {view === "empty" ? (
          <article className="empty-card">
            <div className="empty-card-title"><BookIcon /><h3>Ready for your question</h3></div>
            <p>
              Select an example above or type a scheme question to view verified facts, a direct source link,
              and the latest update date.
            </p>
          </article>
        ) : null}

        {view === "loading" ? (
          <article className="loading-card">
            <div className="loading-label"><span className="pulse-dot" /> Checking official public sources…</div>
            <div className="skeleton-lines" aria-hidden="true">
              <span className="skeleton-line w-three-quarter" />
              <span className="skeleton-line w-full" />
              <span className="skeleton-line w-five-sixth" />
            </div>
            <div className="skeleton-footer" aria-hidden="true">
              <span className="skeleton-chip" />
              <span className="skeleton-line w-third" />
            </div>
          </article>
        ) : null}

        {view === "error" ? (
          <article className="error-card" role="alert">
            <h3>We couldn’t answer that</h3>
            <p>{error}</p>
          </article>
        ) : null}

        {view === "answer" && result ? <AnswerCard result={result} /> : null}
      </section>
    </>
  );
}
