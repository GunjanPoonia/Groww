"""Local development query embedder.

This script is intentionally used only by the local Node retrieval path. Vercel
must use EMBEDDING_API_URL instead. Reads the question from stdin so it is not
exposed in the process argument list, and prints a JSON embedding vector.
"""
from __future__ import annotations

import json
import os
import sys

from sentence_transformers import SentenceTransformer


def main() -> None:
    question = sys.stdin.read()
    if not question.strip():
        raise SystemExit("Empty query")

    model_name = (
        os.getenv("EMBEDDING_MODEL", "").strip()
        or "sentence-transformers/all-MiniLM-L6-v2"
    )
    model = SentenceTransformer(model_name)
    vector = model.encode(
        [question],
        normalize_embeddings=True,
        convert_to_numpy=True,
        show_progress_bar=False,
    )[0]
    print(json.dumps([float(value) for value in vector], separators=(",", ":")))


if __name__ == "__main__":
    main()
