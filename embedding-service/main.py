from fastapi import FastAPI, HTTPException
from pydantic import BaseModel
from typing import Union, List
import os
import numpy as np

app = FastAPI()
_model = None

def get_model():
    global _model
    if _model is None:
        from sentence_transformers import SentenceTransformer
        name = os.getenv("EMBEDDING_MODEL", "sentence-transformers/all-MiniLM-L6-v2")
        _model = (name, SentenceTransformer(name))
    return _model

class EmbedRequest(BaseModel):
    input: Union[str, List[str]]
    model: str | None = None

@app.get("/health")
def health():
    name, _ = get_model()
    return {"ok": True, "model": name}

@app.post("/")
def embed(req: EmbedRequest):
    name, model = get_model()
    texts = [req.input] if isinstance(req.input, str) else req.input
    if not texts or any(not isinstance(t, str) or not t.strip() for t in texts):
        raise HTTPException(status_code=400, detail="input must be a non-empty string or list of strings")
    vectors = model.encode(texts, normalize_embeddings=True, convert_to_numpy=True)
    vectors = np.asarray(vectors, dtype="float32")
    return {"model": name, "embeddings": vectors.tolist()}
