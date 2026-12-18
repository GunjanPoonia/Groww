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

type SchemeBrowserProps = {
  schemes: SourceConfig[];
  onSelect: (title: string) => void;
};

export function SchemeBrowser({ schemes, onSelect }: SchemeBrowserProps) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");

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
        <p className="scheme-browser-hint">
          Click a scheme to draft an exit-load question, then edit it to ask about another fact. The corpus also
          includes official AMC overview pages.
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
                <button type="button" className="scheme-item" onClick={() => onSelect(scheme.title)}>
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
