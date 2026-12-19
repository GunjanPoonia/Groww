"use client";

import { useMemo, useState } from "react";
import type { SourceConfig } from "../lib/sources";
import { SearchIcon } from "./icons";

const CATEGORY_LABELS: Record<string, string> = {
  "small-cap": "Small Cap",
  "mid-cap": "Mid Cap",
  "large-cap": "Large Cap",
  "flexi-cap": "Flexi Cap",
  elss: "ELSS",
};

type FactKey = "exit-load" | "expense-ratio" | "min-sip" | "lock-in" | "riskometer" | "benchmark";

const FACT_TYPES: Array<{ key: FactKey; label: string; question: (title: string) => string }> = [
  { key: "exit-load", label: "Exit Load", question: (title) => `What is the exit load of ${title}?` },
  { key: "expense-ratio", label: "Expense Ratio", question: (title) => `What is the expense ratio of ${title}?` },
  { key: "min-sip", label: "Min SIP", question: (title) => `What is the minimum SIP for ${title}?` },
  { key: "lock-in", label: "Lock-in", question: (title) => `What is the lock-in period for ${title}?` },
  { key: "riskometer", label: "Riskometer", question: (title) => `What is the riskometer of ${title}?` },
  { key: "benchmark", label: "Benchmark", question: (title) => `What is the benchmark of ${title}?` },
];

type SchemeBrowserProps = {
  schemes: SourceConfig[];
  onSelect: (question: string) => void;
};

export function SchemeBrowser({ schemes, onSelect }: SchemeBrowserProps) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [factKey, setFactKey] = useState<FactKey>("exit-load");
  const [lastSchemeTitle, setLastSchemeTitle] = useState<string | null>(null);

  function draftQuestion(nextFactKey: FactKey, title: string): string {
    return FACT_TYPES.find((fact) => fact.key === nextFactKey)!.question(title);
  }

  function handleFactChange(nextFactKey: FactKey): void {
    setFactKey(nextFactKey);
    if (lastSchemeTitle) {
      onSelect(draftQuestion(nextFactKey, lastSchemeTitle));
    }
  }

  function handleSchemeSelect(title: string): void {
    setLastSchemeTitle(title);
    onSelect(draftQuestion(factKey, title));
  }

  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const scheme of schemes) {
      const key = scheme.subCategory ?? "other";
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }

    return [
      { key: "all", label: "All", count: schemes.length },
      ...[...counts.entries()]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([key, count]) => ({ key, label: CATEGORY_LABELS[key] ?? "Other", count })),
    ];
  }, [schemes]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return schemes.filter((scheme) => {
      const matchesCategory = category === "all" || (scheme.subCategory ?? "other") === category;
      const matchesQuery = needle.length === 0 || scheme.title.toLowerCase().includes(needle);
      return matchesCategory && matchesQuery;
    });
  }, [schemes, query, category]);

  return (
    <details className="scheme-browser">
      <summary className="scheme-browser-summary">
        <span className="scheme-browser-summary-text">
          <strong>Browse supported schemes</strong>
          <span className="scheme-browser-count">{schemes.length} schemes</span>
        </span>
        <span className="scheme-browser-chevron" aria-hidden="true">⌄</span>
      </summary>

      <div className="scheme-browser-body">
        <div className="scheme-fact-row">
          <span className="scheme-fact-label">Ask about</span>
          <div className="scheme-fact-chips" role="group" aria-label="Choose which fact to ask about">
            {FACT_TYPES.map((fact) => (
              <button
                key={fact.key}
                type="button"
                className={`scheme-fact-chip${factKey === fact.key ? " is-active" : ""}`}
                aria-pressed={factKey === fact.key}
                onClick={() => handleFactChange(fact.key)}
              >
                {fact.label}
              </button>
            ))}
          </div>
        </div>
        <p className="scheme-browser-hint">
          Click a scheme to draft the question. Official AMC overview pages are also covered.
        </p>

        <label className="scheme-search">
          <span className="scheme-search-icon"><SearchIcon /></span>
          <span className="sr-only">Search supported schemes</span>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search a scheme name…"
          />
        </label>

        <div className="scheme-filters" role="group" aria-label="Filter schemes by category">
          {categories.map((item) => (
            <button
              key={item.key}
              type="button"
              className={`scheme-filter${category === item.key ? " is-active" : ""}`}
              onClick={() => setCategory(item.key)}
            >
              {item.label} <span>{item.count}</span>
            </button>
          ))}
        </div>

        {filtered.length > 0 ? (
          <ul className="scheme-list">
            {filtered.map((scheme) => (
              <li key={scheme.id}>
                <button
                  type="button"
                  className="scheme-item"
                  onClick={() => handleSchemeSelect(scheme.title)}
                >
                  <span className="scheme-title">{scheme.title}</span>
                  <span className="scheme-category">
                    {CATEGORY_LABELS[scheme.subCategory ?? "other"] ?? "Other"}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="scheme-empty">No schemes match your search.</p>
        )}
      </div>
    </details>
  );
}
