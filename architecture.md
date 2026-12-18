# Architecture: Groww MF FAQ Assistant (RAG, Facts-Only)

## 1. Overview
This document describes the implementation architecture for the **Groww Mutual Fund FAQ Assistant**, based on `PRD.md`.

The system is a small, facts-only RAG assistant that answers mutual fund questions using a curated corpus of official public pages. It is designed to be:
- **Vercel-friendly** (deployable as a Next.js app with stateless API routes)
- **Config-driven** (env/config for models, vector DB, retrieval, sources)
- **Transparent** (phase-wise pipeline artifacts stored explicitly)
- **Safe** (no advice, no PII storage, one citation per answer)

## 2. Architecture Principles
1. **Facts-only grounding:** Answers are generated only from retrieved official-source chunks.
2. **Single-source citation:** Every answer includes exactly one clear citation link.
3. **No runtime persistence dependency on Vercel:** Serverless runtime does not rely on local disk for durable state.
4. **Offline ingestion, online serving:** Heavy ingestion/embedding/indexing runs offline (local/CI); Vercel serves query-time retrieval + generation.
5. **Same embedding space:** Query embedding uses the same configured embedding model as ingestion (`sentence-transformers/all-MiniLM-L6-v2` by default).
6. **Config over code:** Models, vector DB connection, top-k, chunking, and sources are configurable.
7. **Defense in depth:** Guardrails at input classification, retrieval/generation prompting, and post-response validation.

## 3. High-Level System (Vercel-Friendly)

```mermaid
flowchart LR
    U[User Browser] --> UI[Next.js UI\nApp Router]
    UI --> API[/POST /api/ask\nVercel Serverless Function/]
    API --> GUARD[Input Guardrails\nPII + Intent Classifier]
    GUARD --> RET[Retriever Service]
    RET --> EMB[Query Embedding Client\nsame model config]
    RET --> CHROMA[(ChromaDB\nHosted HTTP Server)]
    RET --> GEN[Answer Generator]
    GEN --> GROQ[Groq LLM API]
    GEN --> VAL[Response Validator\n1 citation, <=3 sentences, freshness]
    VAL --> API
    API --> UI

    subgraph Offline_Ingestion[Offline Ingestion Pipeline (Local/CI)]
      SRC[config/sources.*] --> LOAD[Phase 1: Loader]
      LOAD --> CHUNK[Phase 2: Chunker]
      CHUNK --> EEMB[Phase 3: Embedder\nall-MiniLM-L6-v2]
      EEMB --> INDEX[Phase 4: Chroma Indexer]
      LOAD --> A1[(data/raw)]
      CHUNK --> A2[(data/chunks)]
      EEMB --> A3[(data/embeddings)]
      INDEX --> A4[(data/vectordb + Chroma collection)]
    end

    INDEX --> CHROMA
```

## 4. Deployment Architecture (Vercel)

### 4.1 Recommended Deployment Shape
- **Frontend + API:** Single Next.js (TypeScript) project deployed to Vercel.
- **Runtime:** Vercel Serverless Functions (Node.js runtime) for `/api/ask`.
- **Vector DB:** Externally hosted ChromaDB reachable over HTTP/HTTPS (`CHROMA_HOST`, `CHROMA_PORT`/URL, auth if used).
- **LLM:** Groq API (server-side only; key in Vercel env var).
- **Ingestion:** Python scripts run locally or in CI (not on Vercel request path).

### 4.2 Why This Is Vercel-Friendly
- No persistent local filesystem required at request time.
- Stateless API route (no in-memory session dependency).
- Secrets stored in Vercel Environment Variables (`GROQ_API_KEY`, Chroma credentials if any).
- Heavy ML work (corpus embedding/index build) is precomputed offline.
- Small runtime bundle for the web app (no local sentence-transformers model in the Vercel function).

### 4.3 Query Embedding in Production (Same-Model Constraint)
The PRD requires the same embedding model for ingestion and retrieval (`sentence-transformers/all-MiniLM-L6-v2` by default).

Recommended options (configurable):
1. **Hosted embedding endpoint (recommended for Vercel):** A small embedding service (or HF Inference endpoint) serving `all-MiniLM-L6-v2`; Vercel API calls it via `EMBEDDING_API_URL`.
2. **Chroma server-side embedding function (if configured):** Query text sent to Chroma setup that uses the same embedding function (only if deployment guarantees same model).
3. **Local dev fallback:** Python embedding script/service used during development.

The config must enforce a single `EMBEDDING_MODEL` value for both ingestion and query paths.

## 5. Components

### 5.1 Frontend (Next.js UI)
**Responsibility:** Tiny user interface for asking questions and viewing cited answers.

**UI elements (per PRD):**
- Welcome line
- 3 example questions
- Input box + submit
- Answer card (answer text + one citation link + "Last updated from sources: <date>")
- Visible note: "Facts-only. No investment advice."
- Disclaimer snippet

**Behavior:**
- Calls `POST /api/ask` with `{ question }`.
- Renders refusal/not-found responses distinctly but consistently.
- Does not collect or store PII.

### 5.2 API Layer (`/api/ask`)
**Responsibility:** Orchestrate validation, classification, retrieval, generation, and response formatting.

**Request:**
```json
{ "question": "What is the expense ratio of HDFC Mid Cap Fund Direct Growth?" }
```

**Response (normalized):**
```json
{
  "answer": "...",
  "citation": { "title": "...", "url": "https://..." },
  "classification": "FACTUAL_ANSWERABLE",
  "lastUpdatedFromSources": "2026-12-17",
  "refused": false
}
```

**Steps:**
1. Validate request (non-empty, length limit).
2. Run PII detection/redaction check (do not log raw PII).
3. Classify intent (`FACTUAL_ANSWERABLE`, `FACTUAL_NOT_FOUND`, `OPINIONATED_ADVICE`, `PII_RISK`, `OUT_OF_SCOPE`).
4. If refusal/PII: return safe template response with official link.
5. Retrieve top-k chunks from Chroma.
6. Generate answer with Groq using retrieved context only.
7. Validate output constraints (single citation, <=3 sentences, freshness line).
8. Return normalized response.

### 5.3 Guardrail & Classification Module
**Responsibility:** Enforce facts-only and no-PII behavior before/after LLM.

**Input checks:**
- PII patterns: PAN, Aadhaar, phone, email, OTP/account-like numbers (conservative regex-based detection).
- Advice intent patterns: "should I buy/sell/hold", "best fund for me", "recommend", "which is better", etc.
- Scope check: MF factual topics supported by corpus.

**Output checks:**
- Exactly one citation URL.
- Citation URL must be from configured/ retrieved source set.
- Max 3 sentences.
- Contains `Last updated from sources:`.
- No advice language.

### 5.4 Retriever Service
**Responsibility:** Fetch relevant chunks for a factual query.

**Flow:**
1. Embed query using configured embedding model/client.
2. Query Chroma collection (`CHROMA_COLLECTION_NAME`) with `TOP_K`.
3. Return ranked chunks with metadata (`chunk_id`, `doc_id`, `url`, `title`, `score`, `text`).
4. Select primary citation source (top relevant chunk/source) for the final answer.

### 5.5 Generation Service (Groq)
**Responsibility:** Produce concise factual answer or refusal using retrieved context.

**Inputs:** user question, classified intent, retrieved chunks, source date.
**Model:** `GROQ_MODEL` from env (Groq provider).
**Prompt rules:**
- Use only provided context
- No advice/performance claims
- <=3 sentences
- One citation link
- Include `Last updated from sources: <date>`
- If insufficient context, return not-found safe response

### 5.6 Config Module
**Responsibility:** Load, validate, and expose runtime config.

**Sources:**
- `.env` / Vercel environment variables
- `config/sources.json` (or `.csv`) for corpus URLs

**Validation examples:**
- `GROQ_API_KEY` required for generation path
- `EMBEDDING_MODEL` non-empty; same value used by ingest and query code paths
- `VECTOR_DB=chroma` (default) with supported values
- `TOP_K`, `CHUNK_SIZE`, `CHUNK_OVERLAP` numeric bounds

### 5.7 Offline Ingestion Pipeline (Scripts)
**Responsibility:** Build explicit phase artifacts and index corpus.

**Recommended implementation:** Python scripts under `scripts/ingest/` (fits sentence-transformers/Chroma ecosystem). These run locally/CI, not in Vercel request runtime.

## 6. Phase-Wise Data Pipeline & Artifacts

### Phase 1: Data Loading
- **Script:** `scripts/ingest/01_load_sources.py` (example)
- **Input:** `config/sources.json`
- **Process:** fetch official pages, extract readable text, normalize whitespace, capture metadata
- **Artifacts:**
  - `data/raw/<doc_id>.html` (raw)
  - `data/raw/<doc_id>.txt` (extracted text, optional but useful)
  - `data/raw/manifest.json`

`manifest.json` record (example):
```json
{
  "doc_id": "hdfc-mid-cap-direct-growth",
  "url": "https://groww.in/mutual-funds/hdfc-mid-cap-fund-direct-growth",
  "title": "HDFC Mid Cap Fund Direct Growth",
  "fetched_at": "2026-12-17T10:00:00Z",
  "status_code": 200,
  "content_path": "data/raw/hdfc-mid-cap-direct-growth.html"
}
```

### Phase 2: Data Chunking
- **Script:** `scripts/ingest/02_chunk.py`
- **Input:** raw extracted text + manifest
- **Strategy:** structure-aware recursive chunking (heading/section-aware where possible), with overlap; parameters from config (`CHUNK_SIZE`, `CHUNK_OVERLAP`)
- **Artifacts:**
  - `data/chunks/chunks.jsonl`
  - `data/chunks/chunk_stats.json`

`chunks.jsonl` record (example):
```json
{
  "chunk_id": "hdfc-mid-cap-direct-growth::003",
  "doc_id": "hdfc-mid-cap-direct-growth",
  "url": "https://groww.in/mutual-funds/hdfc-mid-cap-fund-direct-growth",
  "title": "HDFC Mid Cap Fund Direct Growth",
  "chunk_index": 3,
  "chunk_text": "Expense ratio: ... Exit load: ...",
  "chunking_strategy": "heading_aware_recursive",
  "start_char": 1200,
  "end_char": 1820
}
```

### Phase 3: Data Embedding
- **Script:** `scripts/ingest/03_embed.py`
- **Input:** `chunks.jsonl`
- **Model:** `EMBEDDING_MODEL` (default `sentence-transformers/all-MiniLM-L6-v2`)
- **Artifacts:**
  - `data/embeddings/embeddings.npy` (or `.parquet`)
  - `data/embeddings/embedding_metadata.jsonl`
  - `data/embeddings/embedding_run.json`

### Phase 4: Vector DB Indexing (ChromaDB)
- **Script:** `scripts/ingest/04_index_chroma.py`
- **Input:** embeddings + metadata
- **Process:** create/upsert collection in Chroma with IDs, vectors, documents, metadata
- **Artifacts:**
  - `data/vectordb/index_manifest.json`
  - Chroma collection (local persistent dir for dev, or hosted Chroma for deployment)

`index_manifest.json` (example):
```json
{
  "vector_db": "chroma",
  "collection_name": "mf_faq",
  "embedding_model": "sentence-transformers/all-MiniLM-L6-v2",
  "doc_count": 5,
  "chunk_count": 84,
  "built_at": "2026-12-17T10:15:00Z"
}
```

### Phase 5: Retrieval (Runtime + Logged)
- **Runtime module:** `lib/rag/retriever.ts` (or equivalent)
- **Input:** user question
- **Process:** query embedding (same model) -> Chroma top-k search -> rank/filter
- **Artifact (demo/local runs):** `data/retrieval/logs/<timestamp>_<query_id>.json`
- **Vercel note:** do not write logs to local disk at runtime; use console logs or external store if persistence is needed. Local/demo mode can persist JSON logs.

### Phase 6: Generation (Runtime + Logged)
- **Runtime module:** `lib/rag/generator.ts`
- **Input:** question + retrieved chunks + prompt template
- **Process:** Groq call -> response validation -> citation/freshness enforcement
- **Artifact (demo/local runs):** `data/generation/logs/<timestamp>_<query_id>.json`
- **Vercel note:** same as Phase 5 (no durable local runtime writes).

## 7. Runtime Query Sequence

```mermaid
sequenceDiagram
    autonumber
    participant U as User
    participant UI as Next.js UI
    participant API as /api/ask (Vercel)
    participant G as Guardrails
    participant E as Embedding Client
    participant C as ChromaDB
    participant L as Groq LLM

    U->>UI: Ask MF question
    UI->>API: POST /api/ask {question}
    API->>G: Validate + PII + intent classification
    alt PII or advice/out-of-scope
        G-->>API: Safe refusal / PII warning + official link
        API-->>UI: Normalized refusal response
    else Factual query
        API->>E: Embed query (same model)
        E-->>API: Query vector
        API->>C: Similarity search (top-k)
        C-->>API: Relevant chunks + metadata
        API->>L: Prompt + context chunks (facts-only)
        L-->>API: Draft answer
        API->>G: Validate (1 citation, <=3 sentences, freshness)
        G-->>API: Final answer
        API-->>UI: Answer + citation + last updated
    end
```

## 8. API & Module Design (Suggested)

### 8.1 Suggested Directory Structure
```text
.
├── app/
│   ├── page.tsx                 # Tiny UI
│   └── api/ask/route.ts         # Ask endpoint (Vercel serverless)
├── components/
│   ├── ask-form.tsx
│   ├── answer-card.tsx
│   └── example-questions.tsx
├── lib/
│   ├── config.ts                # Env/config loader + validation
│   ├── guardrails.ts            # PII + intent classification + output checks
│   ├── rag/
│   │   ├── retriever.ts
│   │   ├── generator.ts
│   │   ├── prompt.ts
│   │   └── types.ts
│   ├── vector/
│   │   └── chroma.ts            # Chroma client wrapper
│   └── embeddings/
│       └── client.ts            # Query embedding client (configurable)
├── scripts/
│   └── ingest/
│       ├── 01_load_sources.py
│       ├── 02_chunk.py
│       ├── 03_embed.py
│       └── 04_index_chroma.py
├── config/
│   └── sources.json             # Source URL list (official only)
├── data/                        # Explicit phase artifacts (demo/transparency)
│   ├── raw/
│   ├── chunks/
│   ├── embeddings/
│   ├── vectordb/
│   ├── retrieval/logs/          # local/demo logs
│   └── generation/logs/         # local/demo logs
├── sources.md                   # Deliverable source list
├── sample_qna.md                # Deliverable sample Q&A
├── PRD.md
└── architecture.md
```

### 8.2 Key Interfaces (Conceptual)
```ts
type QueryClassification =
  | "FACTUAL_ANSWERABLE"
  | "FACTUAL_NOT_FOUND"
  | "OPINIONATED_ADVICE"
  | "PII_RISK"
  | "OUT_OF_SCOPE";

type AskResponse = {
  answer: string;
  citation: { title: string; url: string } | null;
  classification: QueryClassification;
  lastUpdatedFromSources: string;
  refused: boolean;
};
```

## 9. Configuration

### 9.1 Environment Variables
```env
GROQ_API_KEY=
GROQ_MODEL=qwen/qwen3-32b
EMBEDDING_MODEL=sentence-transformers/all-MiniLM-L6-v2
EMBEDDING_API_URL=
VECTOR_DB=chroma
CHROMA_URL=
CHROMA_HOST=
CHROMA_PORT=
CHROMA_COLLECTION_NAME=mf_faq
CHROMA_API_KEY=
TOP_K=4
CHUNK_SIZE=700
CHUNK_OVERLAP=100
SOURCE_LAST_UPDATED=2026-12-17
LOG_PERSISTENCE=console   # console|file (file for local/demo only)
```

### 9.2 Config Rules
- `GROQ_MODEL` is read from env (no hardcoded model).
- `EMBEDDING_MODEL` must match across ingestion and query embedding.
- `VECTOR_DB` defaults to `chroma`; adapter interface allows future swap.
- Source URLs come from config file and must be official public pages only.

## 10. Safety, Compliance, and Response Controls

### 10.1 Safety Controls
- **PII guard:** detect and block storage/processing of PAN/Aadhaar/account/OTP/email/phone; return warning.
- **Advice guard:** refuse buy/sell/hold/recommendation/comparison requests.
- **Context-only generation:** LLM prompt instructs "use only provided context."
- **No performance claims:** generator/validator blocks return-comparison language.

### 10.2 Citation & Format Enforcement
Post-generation validator ensures:
- exactly 1 citation link
- <= 3 sentences
- includes `Last updated from sources: <date>`
- citation URL is from retrieved/configured official sources

If validation fails, the API returns a safe fallback (not-found/refusal-style factual response with one official link).

## 11. Observability & Demo Transparency
- **Phase artifacts:** committed/generated under `data/` for demo inspection.
- **Runtime logs (local/demo):** retrieval and generation JSON logs with query, chunk IDs, scores, model, citation.
- **Runtime logs (Vercel):** console-based logs only (no PII, no durable local file dependency).
- **Traceability:** each answer can be traced to retrieved chunk IDs and source URL.

## 12. Vercel Deployment Notes (Implementation Checklist)
- [ ] Use Next.js App Router project structure (`app/`).
- [ ] Keep `/api/ask` stateless and fast; no filesystem writes.
- [ ] Store secrets in Vercel Project Environment Variables.
- [ ] Use external hosted Chroma (`CHROMA_URL`/host+port) for production.
- [ ] Use hosted embedding endpoint for query embeddings (same model as ingestion) or an equivalent configured service.
- [ ] Run ingestion scripts offline and upload/index data before deploy.
- [ ] Commit static demo artifacts (`data/raw`, `data/chunks`, `data/embeddings`, `data/vectordb`, `sources.md`, `sample_qna.md`) as needed for submission.
- [ ] Verify CORS not required for same-origin UI->API calls.
- [ ] Add basic rate/size limits on API input to protect serverless function.

## 13. Risks & Mitigations
- **Serverless disk is ephemeral:** store durable artifacts externally or generate offline; use console logs on Vercel.
- **Chroma not co-located on Vercel:** use hosted Chroma service and configure URL/credentials.
- **Embedding model runtime cost on Vercel:** avoid loading sentence-transformers in serverless function; use hosted query-embedding endpoint with same model.
- **Page structure drift:** keep extraction logic resilient and store raw artifacts for reprocessing.
- **LLM format drift:** enforce post-generation validator for citation/count/freshness.

## 14. Implementation Mapping (PRD -> Architecture)
- **Facts-only + one citation + no advice:** Guardrails + prompt + response validator.
- **Phase-wise explicit artifacts:** `scripts/ingest/*` + `data/*` artifact layout.
- **Config-driven models/DB:** `lib/config.ts` + `.env` + source config.
- **ChromaDB + same embedding model:** Chroma adapter + shared `EMBEDDING_MODEL` config.
- **Groq from env:** server-side generation service using `GROQ_API_KEY` and `GROQ_MODEL`.
- **Vercel-friendly:** Next.js deployment, stateless API, external Chroma/embedding services, no durable local runtime storage.
