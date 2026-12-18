"""Embed cleaned chunks using the configured embedding model.

Phase 5: Embedding
- Reads data/chunks/chunks.jsonl
- Uses EMBEDDING_MODEL from .env/config (default: sentence-transformers/all-MiniLM-L6-v2)
- Saves vectors and metadata explicitly
- Same model name must be used later for query embeddings

Outputs:
- data/embeddings/embeddings.npy
- data/embeddings/embedding_metadata.jsonl
- data/embeddings/embedding_run.json
"""
from __future__ import annotations

import os
from pathlib import Path
from typing import Any

from utils import ensure_dir, read_json, utc_now_iso, write_json, write_jsonl


ROOT = Path(__file__).resolve().parents[2]
CHUNKS_PATH = ROOT / "data" / "chunks" / "chunks.jsonl"
EMB_DIR = ROOT / "data" / "embeddings"
EMBEDDINGS_PATH = EMB_DIR / "embeddings.npy"
METADATA_PATH = EMB_DIR / "embedding_metadata.jsonl"
RUN_PATH = EMB_DIR / "embedding_run.json"

DEFAULT_MODEL = "sentence-transformers/all-MiniLM-L6-v2"


def load_config() -> dict[str, Any]:
    env_path = ROOT / ".env"
    if env_path.exists():
        for line in env_path.read_text(encoding="utf-8-sig").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, value = line.split("=", 1)
            os.environ.setdefault(key.strip(), value.strip())

    model = os.getenv("EMBEDDING_MODEL", DEFAULT_MODEL).strip() or DEFAULT_MODEL
    try:
        batch_size = int(os.getenv("EMBED_BATCH_SIZE", "32").strip())
    except (TypeError, ValueError):
        batch_size = 32
    batch_size = max(1, batch_size)

    return {"model": model, "batch_size": batch_size}


def read_jsonl(path: Path) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    with path.open("r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line:
                rows.append(__import__("json").loads(line))
    return rows


def embed_chunks() -> dict[str, Any]:
    if not CHUNKS_PATH.exists():
        raise FileNotFoundError(f"Missing chunks file: {CHUNKS_PATH}. Run scripts/ingest/03_chunk.py first.")

    cfg = load_config()
    model_name = str(cfg["model"])
    batch_size = int(cfg["batch_size"])

    try:
        import numpy as np
        from sentence_transformers import SentenceTransformer
    except ImportError as e:
        raise RuntimeError(
            "Embedding dependencies are missing. Install them with: "
            "pip install sentence-transformers numpy"
        ) from e

    chunks = read_jsonl(CHUNKS_PATH)
    if not chunks:
        raise ValueError("No chunks found in data/chunks/chunks.jsonl")

    ensure_dir(EMB_DIR)
    print(f"[INFO] Loading embedding model: {model_name}")
    model = SentenceTransformer(model_name)

    texts = [str(c.get("chunk_text", "")) for c in chunks]
    print(f"[INFO] Embedding {len(texts)} chunks (batch_size={batch_size})")
    vectors = model.encode(
        texts,
        batch_size=batch_size,
        show_progress_bar=True,
        convert_to_numpy=True,
        normalize_embeddings=True,
    )
    vectors = np.asarray(vectors, dtype="float32")

    np.save(EMBEDDINGS_PATH, vectors)

    metadata_rows: list[dict[str, Any]] = []
    for chunk, vector in zip(chunks, vectors):
        metadata_rows.append({
            "chunk_id": chunk.get("chunk_id"),
            "doc_id": chunk.get("doc_id"),
            "url": chunk.get("url"),
            "title": chunk.get("title"),
            "chunk_index": chunk.get("chunk_index"),
            "model_name": model_name,
            "vector_dim": int(vector.shape[0]),
        })
    write_jsonl(METADATA_PATH, metadata_rows)

    dims = {int(v.shape[0]) for v in vectors}
    if len(dims) != 1:
        raise RuntimeError(f"Inconsistent vector dimensions detected: {dims}")

    run = {
        "phase": "embedding",
        "created_at": utc_now_iso(),
        "source_chunks": "data/chunks/chunks.jsonl",
        "model": model_name,
        "embedding_file": "data/embeddings/embeddings.npy",
        "metadata_file": "data/embeddings/embedding_metadata.jsonl",
        "batch_size": batch_size,
        "normalize_embeddings": True,
        "vector_dim": dims.pop(),
        "chunk_count": len(chunks),
        "notes": [
            "Use the same EMBEDDING_MODEL for query-time retrieval.",
            "Vectors are L2-normalized for cosine similarity."
        ],
    }
    write_json(RUN_PATH, run)

    print(
        f"[OK] Embedded {len(chunks)} chunks with {model_name} "
        f"(dim={run['vector_dim']}) -> {EMBEDDINGS_PATH.relative_to(ROOT).as_posix()}"
    )
    return run


if __name__ == "__main__":
    embed_chunks()
