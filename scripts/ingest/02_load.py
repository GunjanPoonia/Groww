"""Load scraped HTML documents into cleaned text documents.

Phase 3: Loading the document
- Reads data/raw/manifest.json
- Parses each saved raw HTML file (no new web fetches)
- Extracts visible/main text
- Saves cleaned text and a documents manifest

Outputs:
- data/processed/<doc_id>.txt
- data/processed/documents.json
"""
from __future__ import annotations

import re
from pathlib import Path
from typing import Any

from bs4 import BeautifulSoup

from utils import ensure_dir, read_json, utc_now_iso, write_json


ROOT = Path(__file__).resolve().parents[2]
RAW_MANIFEST_PATH = ROOT / "data" / "raw" / "manifest.json"
PROCESSED_DIR = ROOT / "data" / "processed"
DOCUMENTS_PATH = PROCESSED_DIR / "documents.json"


NOISE_TAGS = [
    "script",
    "style",
    "noscript",
    "svg",
    "canvas",
    "iframe",
    "header",
    "footer",
    "nav",
    "form",
    "button",
]

# Common noise phrases seen on site pages; keep heuristic conservative.
NOISE_LINE_PATTERNS = [
    r"^login$",
    r"^sign up$",
    r"^open demat account$",
    r"^download app$",
    r"^home$",
    r"^mutual funds$",
    r"^stocks$",
    r"^f&o$",
    r"^ipo$",
    r"^us stocks$",
    r"^etfs$",
]


def normalize_text(text: str) -> str:
    # Preserve line breaks but clean whitespace.
    text = text.replace("\r\n", "\n").replace("\r", "\n").replace("\xa0", " ")
    lines: list[str] = []
    seen: set[str] = set()
    for raw in text.split("\n"):
        line = re.sub(r"\s+", " ", raw).strip()
        if not line:
            continue
        low = line.lower()
        if any(re.match(pat, low) for pat in NOISE_LINE_PATTERNS):
            continue
        # Drop very short repeated nav-like tokens, but keep useful short facts like "SIP".
        if len(line) <= 2 and low not in {"sip"}:
            continue
        # Deduplicate consecutive/nearby repeats to reduce nav/menu noise.
        key = low
        if key in seen and len(line) < 80:
            continue
        lines.append(line)
        seen.add(key)
        if len(seen) > 5000:
            seen.clear()
    return "\n".join(lines).strip()


def extract_main_text(html: str) -> str:
    soup = BeautifulSoup(html, "html.parser")
    for tag in soup(NOISE_TAGS):
        tag.decompose()

    # Prefer main content containers if present; fallback to body.
    candidates = []
    for selector in ["main", "article", "[role='main']"]:
        found = soup.select(selector)
        if found:
            candidates.extend(found)
    root = candidates[0] if candidates else (soup.body or soup)

    text = root.get_text("\n", strip=True)
    cleaned = normalize_text(text)

    # Fallback: if extraction is too small, use full-page text.
    if len(cleaned) < 500:
        full = normalize_text(soup.get_text("\n", strip=True))
        if len(full) > len(cleaned):
            cleaned = full
    return cleaned


def extract_structured_facts(html: str) -> list[str]:
    """Recover facts that exist only in the page's embedded JSON payload."""
    facts: list[str] = []
    lock_in = re.search(
        r'"analysis_subject"\s*:\s*"lock_in"\s*,\s*"analysis_desc"\s*:\s*"[^"]+"\s*,\s*"analysis_data"\s*:\s*"(\d+)"',
        html,
    )
    if lock_in:
        facts.append(f"Lock-in period: {lock_in.group(1)} years")
    return facts


def load_documents() -> dict[str, Any]:
    if not RAW_MANIFEST_PATH.exists():
        raise FileNotFoundError(
            f"Missing raw manifest: {RAW_MANIFEST_PATH}. Run scripts/ingest/01_scrape.py first."
        )

    manifest = read_json(RAW_MANIFEST_PATH)
    raw_docs = manifest.get("documents", []) if isinstance(manifest, dict) else []
    if not isinstance(raw_docs, list):
        raise ValueError("Invalid raw manifest format: 'documents' must be a list")

    ensure_dir(PROCESSED_DIR)

    documents: list[dict[str, Any]] = []
    success_count = 0

    for entry in raw_docs:
        if not isinstance(entry, dict):
            continue
        if entry.get("status_code") != 200:
            documents.append({
                "doc_id": entry.get("doc_id"),
                "url": entry.get("url"),
                "title": entry.get("title"),
                "status": "skipped_non_200",
                "source_status_code": entry.get("status_code"),
            })
            continue

        doc_id = str(entry.get("doc_id"))
        html_path = ROOT / str(entry.get("html_path"))
        if not html_path.exists():
            documents.append({
                "doc_id": doc_id,
                "url": entry.get("url"),
                "title": entry.get("title"),
                "status": "missing_html",
                "html_path": str(html_path),
            })
            continue

        html = html_path.read_text(encoding="utf-8", errors="replace")
        text = extract_main_text(html)
        structured_facts = extract_structured_facts(html)
        if structured_facts:
            title = str(entry.get("title") or doc_id)
            facts_block = f"Key facts for {title} (from official source):\n" + "\n".join(structured_facts)
            text = f"{facts_block}\n\n{text}".strip()
        out_path = PROCESSED_DIR / f"{doc_id}.txt"
        out_path.write_text(text, encoding="utf-8")

        # Quick fact-presence signals for QA/debug (not used for answering).
        low = text.lower()
        fact_signals = {
            "expense_ratio": "expense ratio" in low,
            "exit_load": "exit load" in low,
            "minimum_sip": "minimum sip" in low or "min sip" in low or "sip" in low,
            "lock_in": "lock-in" in low or "lock in" in low,
            "riskometer": "riskometer" in low or "very high risk" in low or "risk" in low,
            "benchmark": "benchmark" in low,
        }

        documents.append({
            "doc_id": doc_id,
            "url": entry.get("url"),
            "title": entry.get("title"),
            "category": entry.get("category"),
            "status": "ok",
            "html_path": str(html_path.relative_to(ROOT)).replace("\\", "/"),
            "text_path": str(out_path.relative_to(ROOT)).replace("\\", "/"),
            "char_count": len(text),
            "line_count": len(text.splitlines()) if text else 0,
            "fact_signals": fact_signals,
            "loaded_at": utc_now_iso(),
        })
        success_count += 1
        print(f"[OK] Loaded {doc_id} ({len(text)} chars)")

    result = {
        "phase": "load",
        "created_at": utc_now_iso(),
        "source_manifest": str(RAW_MANIFEST_PATH.relative_to(ROOT)).replace("\\", "/"),
        "processed_dir": str(PROCESSED_DIR.relative_to(ROOT)).replace("\\", "/"),
        "total_documents": len(documents),
        "success_count": success_count,
        "failure_count": len(documents) - success_count,
        "notes": [
            "Loaded from locally scraped HTML files only.",
            "No additional URLs were fetched and no links were crawled."
        ],
        "documents": documents,
    }
    write_json(DOCUMENTS_PATH, result)
    return result


if __name__ == "__main__":
    result = load_documents()
    print(
        f"manifest={DOCUMENTS_PATH.relative_to(ROOT).as_posix()} "
        f"total={result['total_documents']} success={result['success_count']} failure={result['failure_count']}"
    )
