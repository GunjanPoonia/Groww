"""Chunk cleaned documents for retrieval.

Phase 4: Chunking
- Reads data/processed/documents.json + processed .txt files
- Uses config-driven size/overlap (CHUNK_SIZE, CHUNK_OVERLAP from .env/config)
- Strategy: structure-aware recursive chunking (paragraph/sentence/character fallback)
- Stores every chunk with source metadata for citation

Outputs:
- data/chunks/chunks.jsonl
- data/chunks/chunk_stats.json
"""
from __future__ import annotations

import os
import re
from pathlib import Path
from typing import Any

from utils import ensure_dir, read_json, utc_now_iso, write_json, write_jsonl


ROOT = Path(__file__).resolve().parents[2]
DOCS_PATH = ROOT / "data" / "processed" / "documents.json"
CHUNKS_DIR = ROOT / "data" / "chunks"
CHUNKS_PATH = CHUNKS_DIR / "chunks.jsonl"
STATS_PATH = CHUNKS_DIR / "chunk_stats.json"

DEFAULT_CHUNK_SIZE = 700
DEFAULT_CHUNK_OVERLAP = 100
MIN_CHUNK_CHARS = 60
CHUNKING_STRATEGY = "structure_aware_recursive_v1"


def _env_int(name: str, default: int) -> int:
    try:
        value = int(os.getenv(name, str(default)).strip())
    except (TypeError, ValueError):
        return default
    return value if value > 0 else default


def load_config() -> tuple[int, int]:
    # Minimal dotenv support without adding a dependency.
    env_path = ROOT / ".env"
    if env_path.exists():
        for line in env_path.read_text(encoding="utf-8-sig").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, value = line.split("=", 1)
            os.environ.setdefault(key.strip(), value.strip())

    chunk_size = _env_int("CHUNK_SIZE", DEFAULT_CHUNK_SIZE)
    overlap = _env_int("CHUNK_OVERLAP", DEFAULT_CHUNK_OVERLAP)
    if overlap >= chunk_size:
        overlap = max(0, chunk_size // 5)
    return chunk_size, overlap


def _split_paragraphs(text: str) -> list[str]:
    parts = re.split(r"\n\s*\n+", text.strip())
    return [p.strip() for p in parts if p.strip()]


def _split_sentences(text: str) -> list[str]:
    text = re.sub(r"\s+", " ", text).strip()
    if not text:
        return []
    # Conservative split; keeps abbreviations/numbers mostly intact.
    parts = re.split(r"(?<=[.!?])\s+(?=[A-Z0-9₹])", text)
    return [p.strip() for p in parts if p.strip()]


def _split_by_chars(text: str, size: int, overlap: int) -> list[str]:
    if len(text) <= size:
        return [text]
    step = size - overlap
    chunks: list[str] = []
    start = 0
    while start < len(text):
        end = min(start + size, len(text))
        chunks.append(text[start:end].strip())
        if end >= len(text):
            break
        start += step
    return [c for c in chunks if c]


def _chunk_unit(unit: str, size: int, overlap: int) -> list[str]:
    unit = unit.strip()
    if not unit:
        return []
    if len(unit) <= size:
        return [unit]

    sentences = _split_sentences(unit)
    if len(sentences) > 1:
        out: list[str] = []
        buf = ""
        for sentence in sentences:
            if len(sentence) > size:
                if buf:
                    out.append(buf.strip())
                    buf = ""
                out.extend(_split_by_chars(sentence, size, overlap))
                continue
            candidate = f"{buf} {sentence}".strip()
            if len(candidate) <= size:
                buf = candidate
            else:
                if buf:
                    out.append(buf.strip())
                # Carry a small overlap tail into next chunk for context.
                tail = buf[-overlap:] if overlap and buf else ""
                buf = f"{tail} {sentence}".strip()
        if buf:
            out.append(buf.strip())
        return [c for c in out if c]

    return _split_by_chars(unit, size, overlap)


def chunk_text(text: str, size: int, overlap: int) -> list[str]:
    paragraphs = _split_paragraphs(text)
    # Line-only files (cleaned text) may have no blank-line paragraphs:
    # group lines into pseudo-paragraphs using sentence boundaries.
    if len(paragraphs) <= 1:
        paragraphs = [text]

    chunks: list[str] = []
    for para in paragraphs:
        chunks.extend(_chunk_unit(para, size, overlap))

    merged: list[str] = []
    for chunk in chunks:
        if merged and len(merged[-1]) + len(chunk) + 1 <= size:
            merged[-1] = f"{merged[-1]}\n{chunk}".strip()
        else:
            merged.append(chunk)

    # Drop tiny fragments unless they are the only chunk.
    if len(merged) > 1:
        merged = [m for m in merged if len(m) >= MIN_CHUNK_CHARS] or merged
    return merged


def chunk_documents() -> dict[str, Any]:
    if not DOCS_PATH.exists():
        raise FileNotFoundError(
            f"Missing processed docs manifest: {DOCS_PATH}. Run scripts/ingest/02_load.py first."
        )

    chunk_size, overlap = load_config()
    ensure_dir(CHUNKS_DIR)

    docs = read_json(DOCS_PATH)
    doc_entries = docs.get("documents", []) if isinstance(docs, dict) else []
    if not isinstance(doc_entries, list):
        raise ValueError("Invalid processed documents manifest format")

    all_chunks: list[dict[str, Any]] = []
    per_doc_stats: list[dict[str, Any]] = []

    for doc in doc_entries:
        if not isinstance(doc, dict) or doc.get("status") != "ok":
            continue
        doc_id = str(doc.get("doc_id"))
        rel_text_path = str(doc.get("text_path") or "")
        if not rel_text_path:
            continue
        text_path = ROOT / rel_text_path
        if not text_path.exists():
            continue

        text = text_path.read_text(encoding="utf-8", errors="replace")
        parts = chunk_text(text, chunk_size, overlap)

        for idx, part in enumerate(parts):
            all_chunks.append({
                "chunk_id": f"{doc_id}::{idx:03d}",
                "doc_id": doc_id,
                "url": doc.get("url"),
                "title": doc.get("title"),
                "category": doc.get("category"),
                "chunk_index": idx,
                "chunk_text": part,
                "char_count": len(part),
                "chunking_strategy": CHUNKING_STRATEGY,
                "chunk_size_config": chunk_size,
                "overlap_config": overlap,
                "created_at": utc_now_iso(),
            })

        sizes = [len(p) for p in parts]
        per_doc_stats.append({
            "doc_id": doc_id,
            "chunk_count": len(parts),
            "avg_chunk_chars": round(sum(sizes) / len(sizes), 2) if sizes else 0,
            "min_chunk_chars": min(sizes) if sizes else 0,
            "max_chunk_chars": max(sizes) if sizes else 0,
        })
        print(f"[OK] Chunked {doc_id}: {len(parts)} chunks")

    write_jsonl(CHUNKS_PATH, all_chunks)

    all_sizes = [c["char_count"] for c in all_chunks]
    stats = {
        "phase": "chunking",
        "created_at": utc_now_iso(),
        "source_manifest": "data/processed/documents.json",
        "chunk_file": "data/chunks/chunks.jsonl",
        "strategy": CHUNKING_STRATEGY,
        "chunk_size": chunk_size,
        "overlap": overlap,
        "total_chunks": len(all_chunks),
        "avg_chunk_chars": round(sum(all_sizes) / len(all_sizes), 2) if all_sizes else 0,
        "min_chunk_chars": min(all_sizes) if all_sizes else 0,
        "max_chunk_chars": max(all_sizes) if all_sizes else 0,
        "per_document": per_doc_stats,
    }
    write_json(STATS_PATH, stats)
    return stats


if __name__ == "__main__":
    result = chunk_documents()
    print(
        f"chunks={result['total_chunks']} strategy={result['strategy']} "
        f"size={result['chunk_size']} overlap={result['overlap']}"
    )
