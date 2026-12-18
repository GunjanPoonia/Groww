"""Index generated embeddings into Chroma for retrieval.

Phase 6: Storing data in Vector DB (Chroma)
- Reads data/embeddings/embeddings.npy + embedding_metadata.jsonl + chunks.jsonl
- Supports local persistent Chroma for dev and hosted HTTP Chroma via CHROMA_URL/host/port
- Rebuilds/upserts the configured collection with embeddings and metadata
- Saves data/vectordb/index_manifest.json
- Runs a smoke query when sentence-transformers is available

Outputs:
- Chroma collection in local persistent DB or hosted Chroma
- data/vectordb/index_manifest.json
"""
from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

import numpy as np

from utils import ensure_dir, read_json, utc_now_iso, write_json


ROOT = Path(__file__).resolve().parents[2]
EMBEDDINGS_PATH = ROOT / "data" / "embeddings" / "embeddings.npy"
META_PATH = ROOT / "data" / "embeddings" / "embedding_metadata.jsonl"
CHUNKS_PATH = ROOT / "data" / "chunks" / "chunks.jsonl"
EMBEDDING_RUN_PATH = ROOT / "data" / "embeddings" / "embedding_run.json"
VECTORDB_DIR = ROOT / "data" / "vectordb"
MANIFEST_PATH = VECTORDB_DIR / "index_manifest.json"

DEFAULT_COLLECTION = "mf_faq"
DEFAULT_LOCAL_PERSIST_DIR = ROOT / "data" / "chroma"
DEFAULT_SMOKE_QUERY = "expense ratio HDFC Mid Cap"


def load_dotenv() -> None:
    env_path = ROOT / ".env"
    if not env_path.exists():
        return
    for line in env_path.read_text(encoding="utf-8-sig").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip())


def load_config() -> dict[str, Any]:
    load_dotenv()

    host = os.getenv("CHROMA_HOST", "").strip()
    port = os.getenv("CHROMA_PORT", "").strip()
    url = os.getenv("CHROMA_URL", "").strip()

    if url:
        mode = "http"
        parsed = urlparse(url)
        scheme = (parsed.scheme or "http").lower()
        default_port = 443 if scheme == "https" else 80
        connection: dict[str, Any] = {
            "url": url,
            "host": parsed.hostname,
            "port": parsed.port or default_port,
            "ssl": scheme == "https",
        }
    elif host and port:
        mode = "http"
        connection = {
            "host": host,
            "port": int(port) if port.isdigit() else port,
            "ssl": os.getenv("CHROMA_SSL", "false").strip().lower() in {"1", "true", "yes"},
        }
    else:
        mode = "local"
        persist_dir = os.getenv("CHROMA_PERSIST_DIR", str(DEFAULT_LOCAL_PERSIST_DIR)).strip()
        connection = {"persist_dir": persist_dir}

    try:
        top_k = int(os.getenv("TOP_K", "4").strip() or 4)
    except (TypeError, ValueError):
        top_k = 4

    return {
        "vector_db": os.getenv("VECTOR_DB", "chroma").strip().lower(),
        "mode": mode,
        "connection": connection,
        "collection_name": (
            os.getenv("CHROMA_COLLECTION_NAME", DEFAULT_COLLECTION).strip() or DEFAULT_COLLECTION
        ),
        "api_key": os.getenv("CHROMA_API_KEY", "").strip(),
        "top_k": max(1, top_k),
        "source_last_updated": os.getenv("SOURCE_LAST_UPDATED", "").strip(),
    }


def read_jsonl(path: Path) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    with path.open("r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line:
                rows.append(json.loads(line))
    return rows


def sanitize_metadata(value: Any) -> Any:
    """Chroma metadata values must be str/int/float/bool."""
    if value is None:
        return ""
    if isinstance(value, (str, int, float, bool)):
        return value
    return str(value)


def build_chroma_client(cfg: dict[str, Any]) -> Any:
    try:
        import chromadb
        from chromadb.config import Settings
    except ImportError as e:  # pragma: no cover
        raise RuntimeError("chromadb is not installed. Install with: pip install chromadb") from e

    if cfg["vector_db"] != "chroma":
        raise ValueError(f"Unsupported VECTOR_DB value: {cfg['vector_db']}")

    if cfg["mode"] == "http":
        conn = cfg["connection"]
        headers = {"Authorization": f"Bearer {cfg['api_key']}"} if cfg["api_key"] else None
        kwargs: dict[str, Any] = {
            "ssl": bool(conn.get("ssl", False)),
        }
        if headers is not None:
            kwargs["headers"] = headers

        if conn.get("url"):
            kwargs["url"] = str(conn["url"])
        elif conn.get("host") and conn.get("port"):
            kwargs["host"] = str(conn["host"])
            kwargs["port"] = conn["port"]

        try:
            return chromadb.HttpClient(**kwargs)
        except TypeError:
            # Older/newer chromadb versions may not accept url/headers kwargs together.
            kwargs.pop("url", None)
            if not kwargs.get("host") and conn.get("host"):
                kwargs["host"] = str(conn["host"])
                kwargs["port"] = conn["port"]
            return chromadb.HttpClient(**kwargs)

    persist_dir = str(cfg["connection"].get("persist_dir") or DEFAULT_LOCAL_PERSIST_DIR)
    ensure_dir(persist_dir)
    return chromadb.PersistentClient(
        path=persist_dir,
        settings=Settings(anonymized_telemetry=False),
    )


def get_or_create_collection(client: Any, collection_name: str) -> Any:
    metadata = {"hnsw:space": "cosine"}
    try:
        return client.get_collection(collection_name)
    except Exception:
        return client.create_collection(name=collection_name, metadata=metadata)


def smoke_query(client: Any, collection: Any, cfg: dict[str, Any], model_name: str) -> dict[str, Any]:
    try:
        from sentence_transformers import SentenceTransformer
    except ImportError:
        return {"ran": False, "reason": "sentence-transformers not installed in this environment"}

    model = SentenceTransformer(model_name)
    query_vector = np.asarray(
        model.encode([DEFAULT_SMOKE_QUERY], normalize_embeddings=True, convert_to_numpy=True),
        dtype="float32",
    )

    result = collection.query(
        query_embeddings=[query_vector[0].tolist()],
        n_results=min(cfg["top_k"], max(1, collection.count())),
        include=["metadatas", "documents", "distances"],
    )

    metadatas = (result.get("metadatas") or [[]])[0]
    distances = (result.get("distances") or [[]])[0]
    items = []
    for meta, distance in zip(metadatas, distances):
        items.append({
            "chunk_id": meta.get("chunk_id"),
            "url": meta.get("url"),
            "title": meta.get("title"),
            "distance": float(distance) if distance is not None else None,
        })

    return {
        "ran": True,
        "query": DEFAULT_SMOKE_QUERY,
        "model": model_name,
        "top_k": cfg["top_k"],
        "results": items,
    }


def index_chroma() -> dict[str, Any]:
    for required in [EMBEDDINGS_PATH, META_PATH, CHUNKS_PATH]:
        if not required.exists():
            raise FileNotFoundError(f"Missing required artifact: {required}. Run earlier ingestion phases first.")

    cfg = load_config()
    ensure_dir(VECTORDB_DIR)

    embeddings = np.load(EMBEDDINGS_PATH)
    if embeddings.ndim != 2:
        raise ValueError(f"Invalid embeddings shape: {embeddings.shape}")

    metadata_rows = read_jsonl(META_PATH)
    chunk_rows = read_jsonl(CHUNKS_PATH)
    if len(metadata_rows) != embeddings.shape[0]:
        raise ValueError(
            f"Embedding count ({embeddings.shape[0]}) != metadata count ({len(metadata_rows)})"
        )

    chunk_by_id = {str(row.get("chunk_id")): row for row in chunk_rows}
    embedding_run = read_json(EMBEDDING_RUN_PATH) if EMBEDDING_RUN_PATH.exists() else {}
    model_name = str(embedding_run.get("model") or os.getenv("EMBEDDING_MODEL") or "")

    ids: list[str] = []
    documents: list[str] = []
    metadatas: list[dict[str, Any]] = []

    for i, meta in enumerate(metadata_rows):
        chunk_id = str(meta.get("chunk_id") or f"chunk::{i}")
        chunk = chunk_by_id.get(chunk_id, {})
        ids.append(chunk_id)
        documents.append(str(chunk.get("chunk_text") or ""))

        base_metadata = {
            "chunk_id": chunk_id,
            "doc_id": meta.get("doc_id") or chunk.get("doc_id"),
            "url": meta.get("url") or chunk.get("url"),
            "title": meta.get("title") or chunk.get("title"),
            "category": chunk.get("category"),
            "chunk_index": meta.get("chunk_index", chunk.get("chunk_index")),
            "chunking_strategy": chunk.get("chunking_strategy"),
            "model_name": meta.get("model_name") or model_name,
            "vector_dim": meta.get("vector_dim", embeddings.shape[1]),
            "source_last_updated": cfg["source_last_updated"],
        }
        metadatas.append({k: sanitize_metadata(v) for k, v in base_metadata.items()})

    client = build_chroma_client(cfg)
    collection_name = str(cfg["collection_name"])

    # Rebuild collection so removed/updated sources do not leave stale chunks.
    try:
        client.delete_collection(collection_name)
        deleted = True
    except Exception:
        deleted = False

    collection = get_or_create_collection(client, collection_name)

    batch_size = 256
    for start in range(0, len(ids), batch_size):
        end = min(start + batch_size, len(ids))
        collection.upsert(
            ids=ids[start:end],
            embeddings=embeddings[start:end].tolist(),
            documents=documents[start:end],
            metadatas=metadatas[start:end],
        )

    smoke = smoke_query(client, collection, cfg, model_name)

    manifest = {
        "phase": "vectordb_indexing",
        "created_at": utc_now_iso(),
        "vector_db": cfg["vector_db"],
        "mode": cfg["mode"],
        "connection": {
            k: sanitize_metadata(v) for k, v in cfg["connection"].items() if v not in (None, "")
        },
        "collection_name": collection_name,
        "embedding_model": model_name,
        "vector_dim": int(embeddings.shape[1]),
        "doc_count": len({str(m.get("doc_id")) for m in metadatas}),
        "chunk_count": len(ids),
        "collection_count_after_upsert": collection.count(),
        "collection_deleted_before_rebuild": deleted,
        "top_k": cfg["top_k"],
        "source_last_updated": cfg["source_last_updated"],
        "built_at": utc_now_iso(),
        "smoke_query": smoke,
        "notes": [
            "Only local artifacts from prior phases were indexed; no new web sources were fetched.",
            "Vectors are precomputed with the configured embedding model and stored directly in Chroma.",
            "For Vercel, point CHROMA_URL/CHROMA_HOST to a hosted Chroma instance."
        ],
    }
    write_json(MANIFEST_PATH, manifest)

    print(
        f"[OK] Indexed {len(ids)} chunks into {cfg['vector_db']} collection '{collection_name}' "
        f"(mode={cfg['mode']}, dim={embeddings.shape[1]})"
    )
    if smoke.get("ran"):
        print(f"[OK] Smoke query returned {len(smoke.get('results', []))} results")
    else:
        print(f"[SKIP] Smoke query: {smoke.get('reason')}")
    return manifest


if __name__ == "__main__":
    index_chroma()
