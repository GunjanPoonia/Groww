# PRD: Groww MF FAQ Assistant (RAG-based, Facts-Only)

## 1. Overview
- **Product name:** Groww Mutual Fund FAQ Assistant
- **Document version:** 1.0
- **Date:** 2026-12-17
- **Owner:** Groww (demo/prototype)
- **Status:** Draft for implementation

### 1.1 Problem Statement
Build a small FAQ assistant that answers factual questions about mutual fund schemes (e.g., expense ratio, exit load, minimum SIP, ELSS lock-in, riskometer, benchmark, and how to download statements) using only official public pages. Every answer must include one source link. The assistant must not provide investment advice.

### 1.2 Goal
Deliver a working, Vercel-friendly RAG prototype that retrieves facts from a small, curated corpus of official Groww mutual fund pages and returns concise, cited answers with transparent, phase-wise stored pipeline artifacts.

### 1.3 Non-Goals
- No investment advice, recommendations, or buy/sell/hold opinions.
- No performance computation, return comparison, or ranking.
- No user accounts, PII collection, or personalized portfolio analysis.
- No use of non-official sources (blogs, forums, third-party aggregators as citations).

## 2. Target Users
- **Retail users** comparing mutual fund schemes and looking for quick factual answers.
- **Support/content teams** handling repetitive mutual fund questions.

## 3. Scope

### 3.1 In-Scope Corpus (Seed URLs)
Only official public pages are used. Initial seed corpus (AMC + 4 scheme pages):

| # | Page | URL |
|---|------|-----|
| 1 | AMC Overview — HDFC Mutual Fund | https://groww.in/mutual-funds/amc/hdfc-mutual-funds |
| 2 | Large Cap — HDFC Large Cap Fund Direct Growth | https://groww.in/mutual-funds/hdfc-large-cap-fund-direct-growth |
| 3 | Flexi Cap — HDFC Flexi Cap Direct Plan Growth | https://groww.in/mutual-funds/hdfc-equity-fund-direct-growth |
| 4 | ELSS (Tax Saver) — HDFC ELSS Tax Saver Fund Direct Plan Growth | https://groww.in/mutual-funds/hdfc-elss-tax-saver-fund-direct-plan-growth |
| 5 | Mid Cap — HDFC Mid Cap Fund Direct Growth | https://groww.in/mutual-funds/hdfc-mid-cap-fund-direct-growth |

**Corpus expansion rule:** The implementation may expand to 15–25 official public URLs (Groww official MF pages and/or AMC/SEBI/AMFI official pages) to support statement-download and general MF factual questions. All sources must be documented in `sources.csv`/`sources.md`.

### 3.2 Supported Question Types (Factual Only)
- Expense ratio of a scheme
- Exit load
- Minimum SIP / minimum investment
- ELSS lock-in period
- Riskometer / risk level
- Benchmark
- How to download capital gains / statements (facts from official pages)

### 3.3 Out-of-Scope / Refusal Cases
- “Should I buy/sell/hold X?”
- “Which fund is better for me?”
- Portfolio recommendations or suitability advice
- Performance comparisons/return calculations
- Requests involving PII (PAN, Aadhaar, account number, OTP, email, phone)

## 4. User Experience (Tiny UI)
- **Welcome line:** Brief intro to the assistant.
- **3 example questions** (clickable or copyable), e.g.:
  1. “What is the expense ratio of HDFC Mid Cap Fund Direct Growth?”
  2. “What is the exit load for HDFC Large Cap Fund Direct Growth?”
  3. “What is the lock-in period for HDFC ELSS Tax Saver Fund Direct Plan Growth?”
- **Visible note:** “Facts-only. No investment advice.”
- **Disclaimer snippet (UI):** “This assistant provides factual information from official public sources only. It does not provide investment advice, recommendations, or performance comparisons.”
- **Answer format:** ≤3 sentences, includes **one clear citation link**, and includes `Last updated from sources: <date>`.
- **Refusal format:** Polite, facts-only message + one relevant educational/official link (no advice).

## 5. Functional Requirements

### 5.1 FAQ Assistant Behavior
1. **Factual answering only:** Answer only when the requested fact is supported by retrieved corpus content.
2. **Single citation required:** Every answer must include exactly one clear source link (the most relevant official page used).
3. **Concise responses:** Maximum 3 sentences per answer (excluding the citation line/inline link if formatted separately by UI; total response must remain concise).
4. **Freshness marker:** Every answer includes `Last updated from sources: <YYYY-MM-DD>` (date of source ingestion/build or configured source-update date).
5. **No-hallucination fallback:** If the fact is not found in the corpus, respond that the information is not available in the configured official sources and provide one relevant official link.
6. **Opinionated/portfolio refusal:** Detect advice-seeking or opinionated queries and refuse politely with a facts-only message and one relevant educational link.
7. **PII guardrail:** Do not accept/store PAN, Aadhaar, account numbers, OTPs, emails, or phone numbers. If user provides PII, warn them not to share it and do not persist it.

### 5.2 Query Handling Logic (W1: Thinking Like a Model)
- Identify the **exact fact** requested (field + scheme + intent).
- Classify query as: `FACTUAL_ANSWERABLE`, `FACTUAL_NOT_FOUND`, `OPINIONATED_ADVICE`, `PII_RISK`, or `OUT_OF_SCOPE`.
- Route accordingly: answer with citation, safe not-found response, or polite refusal.

## 6. RAG Pipeline (Phase-Wise, Explicit Artifact Storage)
The system must be implemented in phases, with each stage's data stored explicitly for demo/inspection.

### Phase 1 — Data Loading
- **Input:** `config` source list (seed URLs + optional expanded official URLs).
- **Process:** Fetch public pages (HTTP), extract main textual content, capture metadata.
- **Stored artifacts (explicit):**
  - `data/raw/<doc_id>.html` (or `.txt`) — raw fetched content
  - `data/raw/manifest.json` — URL, fetch timestamp, status, title, doc_id
- **Notes:** Public sources only; no backend/app screenshots.

### Phase 2 — Data Chunking
- **Input:** Phase 1 extracted text.
- **Process:** Chunk text using a strategy selected based on data structure (AI coding agent decides and documents the chosen strategy in config/README). Recommended default: heading/section-aware recursive chunking with overlap (e.g., 500–800 chars, 80–120 overlap) tuned to page layout.
- **Stored artifacts (explicit):**
  - `data/chunks/chunks.jsonl` (or `.json`) — chunk_id, doc_id, url, title, chunk_text, chunk_index, start/end offsets (if available), chunking_strategy
  - `data/chunks/chunk_stats.json` — counts, avg/min/max chunk size

### Phase 3 — Data Embedding
- **Input:** chunks from Phase 2.
- **Process:** Generate embeddings using configured embedding model.
- **Default model:** `sentence-transformers/all-MiniLM-L6-v2`
- **Stored artifacts (explicit):**
  - `data/embeddings/embeddings.npy` or `embeddings.parquet` (vectors)
  - `data/embeddings/embedding_metadata.jsonl` (chunk_id, doc_id, url, model_name, vector_dim)
  - `data/embeddings/embedding_run.json` (model, timestamp, count)

### Phase 4 — Vector DB Indexing (ChromaDB)
- **Input:** embeddings + metadata.
- **Process:** Upsert into ChromaDB collection.
- **Vector DB:** ChromaDB (default), configurable.
- **Stored artifacts (explicit):**
  - Chroma persisted collection (local dev path) / collection name + metadata export
  - `data/vectordb/index_manifest.json` (collection_name, embedding_model, doc_count, chunk_count, built_at)

### Phase 5 — Retrieval
- **Input:** user query.
- **Process:** Embed query using the **same embedding model** as ingestion; retrieve top-k relevant chunks from the **same vector DB/collection**.
- **Stored artifacts (explicit):**
  - `data/retrieval/logs/<timestamp>_<query_id>.json` — query, top_k, retrieved chunk_ids, scores, URLs, selected source

### Phase 6 — Generation (LLM Answer)
- **Input:** user query + retrieved chunks + prompt instructions.
- **Process:** LLM generates a concise factual answer or refusal using only retrieved context.
- **Model provider:** Groq (API key via env)
- **Model:** configurable via `.env` (default from env, e.g. `GROQ_MODEL=qwen/qwen3-32b` or the team-specified model value; see config)
- **Stored artifacts (explicit):**
  - `data/generation/logs/<timestamp>_<query_id>.json` — prompt version, model, context chunk_ids, final answer, citation URL, classification

## 7. Configuration (Must Be Config-Driven)
All key settings must be changeable via config/env (no hardcoding):

```env
# .env (example)
GROQ_API_KEY=...
GROQ_MODEL=qwen/qwen3-32b
EMBEDDING_MODEL=sentence-transformers/all-MiniLM-L6-v2
VECTOR_DB=chroma
CHROMA_COLLECTION_NAME=mf_faq
CHROMA_PERSIST_DIR=./data/chroma
CHROMA_HOST=
CHROMA_PORT=
TOP_K=4
CHUNK_SIZE=700
CHUNK_OVERLAP=100
SOURCE_LAST_UPDATED=2026-12-17
```

**Config requirements:**
- Embedding model used for ingestion and retrieval must be the same (enforced by config validation).
- Vector DB must be configurable (default: `chroma`).
- LLM model must be read from `.env`.
- Source list must be configurable (e.g., `config/sources.json` or `config/sources.csv`).

## 8. Suggested Vercel-Friendly Architecture

### 8.1 Deployment Target
- **Primary target:** Vercel (web prototype + API).
- **Recommended stack:** Next.js (App Router) with TypeScript for a single deployable Vercel project (UI + API routes).

### 8.2 Vercel Constraints & Design Choices
- **No persistent local filesystem on serverless runtime:** Do not rely on runtime writes to local disk for durable storage. Use `/tmp` only for transient processing if absolutely needed.
- **Prebuilt artifacts:** Phase 1–4 artifacts (raw/chunks/embeddings/index manifest) are generated offline (local script/CI) and committed or stored in external storage; the deployed app reads them.
- **Chroma on Vercel:** For Vercel deployment, use one of:
  1. **External Chroma server** (recommended for demo) via `CHROMA_HOST/PORT` (HTTP client), or
  2. **Prebuilt local index loaded in a non-serverless runtime** (not default for Vercel), or
  3. **Config-swappable vector backend** (future) while keeping Chroma as default.
- **Secrets:** `GROQ_API_KEY` stored in Vercel Environment Variables (never committed).
- **Stateless API:** Query endpoint performs retrieval + generation per request; no in-memory session state required.
- **Cold-start friendly:** Load minimal runtime dependencies; keep embedding/query path lightweight.

### 8.3 High-Level Components
- **Frontend (Next.js UI):** chat/input box, example questions, answer card, citation link, disclaimer.
- **API route (`/api/ask`):** validates input, classifies query, retrieves chunks, calls Groq, returns structured response.
- **Ingestion scripts (`scripts/ingest/*`):** run locally/CI to produce explicit phase artifacts.
- **Config module:** central config loader/validator (`.env` + source list).

## 9. Prompting & Safety (W2/W3)

### 9.1 System/Instruction Rules
- Use only provided context from official sources.
- Answer factual questions only.
- Keep answer ≤3 sentences.
- Include exactly one citation link.
- Include `Last updated from sources: <date>`.
- If asked for advice/opinion/comparison/performance prediction: refuse politely and provide an official educational link.
- If context is insufficient: say so clearly (no guessing).

### 9.2 Refusal Template (Example)
> “I can help with factual information from official sources only, and I can’t provide investment advice or recommendations. For general investor education, see: <official educational link>.”

### 9.3 PII Handling
- Detect common PII patterns (PAN-like, Aadhaar-like, phone/email, OTP/account numbers).
- Do not log or store raw PII.
- Return a safety message asking the user to remove sensitive information.

## 10. Data & Logging (Demo/Transparency)
- Store phase-wise artifacts explicitly (Sections 6.1–6.6) for demonstration.
- Maintain a `sources.csv` / `sources.md` listing all URLs used.
- Keep query/generation logs free of PII (redact before persistence).
- Include a sample Q&A file with 5–10 queries, answers, and links.

## 11. Deliverables
1. **Working prototype link** (Vercel deployment) or ≤3-min demo video.
2. **Source list** (`sources.csv` or `sources.md`) with 15–25 official URLs used.
3. **README** with setup steps, scope (AMC + schemes), architecture/phases, and known limits.
4. **Sample Q&A file** (5–10 queries with assistant answers + links).
5. **Disclaimer snippet** used in UI (facts-only, no advice).
6. **Phase artifacts/evidence** (or documented paths/screenshots) showing stored outputs for loading, chunking, embedding, indexing, retrieval, and generation.

## 12. Acceptance Criteria
- [ ] Answers factual MF queries from the configured corpus.
- [ ] Every answer includes exactly one clear citation link.
- [ ] Every answer is ≤3 sentences and includes `Last updated from sources: <date>`.
- [ ] Opinionated/advice queries are politely refused with an educational/official link.
- [ ] No PII is stored; PII inputs trigger a safe warning.
- [ ] No performance claims or return calculations are produced.
- [ ] RAG pipeline is implemented phase-wise with explicit stored artifacts per phase.
- [ ] Embedding model is `sentence-transformers/all-MiniLM-L6-v2` by default and configurable.
- [ ] Retrieval uses the same embedding model and same vector DB/collection as ingestion.
- [ ] Vector DB is ChromaDB by default and configurable.
- [ ] LLM uses Groq API key and model from `.env`.
- [ ] App is Vercel-friendly (deployable, env-based config, no runtime persistent local storage dependency).

## 13. Milestones (Suggested)
1. **M1 — Setup & Config:** project scaffold, config/env loader, source list.
2. **M2 — Ingestion Artifacts:** loading + chunking + embeddings + Chroma indexing scripts with stored outputs.
3. **M3 — RAG API:** retrieval + Groq generation + classification/refusal/citation enforcement.
4. **M4 — UI:** tiny chat UI with welcome line, 3 examples, disclaimer.
5. **M5 — QA & Packaging:** sample Q&A, source list, README, Vercel deployment/demo.

## 14. Risks & Known Limits
- **Chroma persistence on Vercel:** local Chroma persistence is not durable in serverless environments; use external Chroma service or prebuilt external index for deployment.
- **Source page structure changes:** scraping/extraction may break if page layout changes.
- **Limited corpus:** questions outside the 15–25 URL scope may return not-found/refusal.
- **Model variability:** LLM may phrase answers differently; citation and safety guards must be enforced post-generation.
- **No real-time NAV/performance:** by design, the assistant does not compute or claim performance.

## 15. Open Questions (to confirm during implementation)
- Exact Groq model ID to use in `.env` (problem note mentions `qwen/qwen3.8-27b`; confirm valid Groq model name at implementation time).
- Preferred Chroma deployment mode for Vercel demo (hosted Chroma server vs. alternative compatible hosted vector store behind the same config interface).
- Whether to include AMFI/SEBI statement-download pages in the initial 15–25 source list for the “download capital gains statement” query.