# Embedding API (for Vercel runtime)

Small FastAPI service that embeds queries with `sentence-transformers/all-MiniLM-L6-v2` (same model used by ingestion).

## Endpoint
- `POST /`
  - Request: `{"model":"sentence-transformers/all-MiniLM-L6-v2","input":"your question"}`
  - Response: `{"model":"sentence-transformers/all-MiniLM-L6-v2","embeddings":[[...384 floats...]]}`
- `GET /health` -> `{"ok":true,"model":"..."}`

## Railway deploy
1. Push this repo (or deploy this folder as a service).
2. Railway project -> `+ Create` -> `GitHub Repo` (select `Groww`) / or Docker service.
3. Set **Root Directory** to `embedding-service` (important).
4. Railway will build using the `Dockerfile`.
5. Variables: `EMBEDDING_MODEL=sentence-transformers/all-MiniLM-L6-v2` (optional; defaulted).
6. Networking -> **Generate Domain**, port **8080**.
7. Verify: `https://<embedding-domain>/health`

Then set in Vercel:
- `EMBEDDING_API_URL=https://<embedding-domain>/` (or without trailing slash)
- `EMBEDDING_MODEL=sentence-transformers/all-MiniLM-L6-v2`
- `EMBEDDING_API_KEY=` (empty, unless you add auth)
