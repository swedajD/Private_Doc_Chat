# Private Document Chat (RAG)

A multi-tenant private document Q&A web application built with **ASP.NET Core 10**, **EF Core**, **PostgreSQL + `pgvector`**, and **React + TypeScript + Vite + Tailwind CSS**. Users organize work into separate chats—each with its own isolated document vault—and receive answers backed strictly by **server-verified verbatim citations**, or **`not found`**.

**Live Demo:** [https://private-doc-chat.onrender.com](https://private-doc-chat.onrender.com) _(hosted on Render free tier; initial cold start after 15 min idle takes ~30–60s)_

---

## 1. How to Run It

### Live URL

Open [https://private-doc-chat.onrender.com](https://private-doc-chat.onrender.com), register an account, create one or more chats, upload `.txt`, `.md`, or `.pdf` files into a chat's vault, and ask questions.

### Option A: One Command with Docker Compose

Starts PostgreSQL 18 + `pgvector`, initializes [scripts/init-postgres.sql](scripts/init-postgres.sql), builds `client/` into `wwwroot`, and serves the monolith on **`http://localhost:8080`**:

```bash
cp .env.example .env
# Edit .env with a local Postgres password and your Gemini API key
docker compose up --build
```

### Option B: One Command Locally (Without Docker)

Prerequisites: [.NET 10 SDK](https://dotnet.microsoft.com/), Node.js 22+, PostgreSQL with `pgvector` ([scripts/init-postgres.sql](scripts/init-postgres.sql)), and a Gemini API key.

```powershell
dotnet user-secrets set "ConnectionStrings:Default" "Host=localhost;Port=5432;Database=private_doc_chat;Username=postgres;Password=YOUR_PASSWORD" --project src/PrivateDocChat.Api/PrivateDocChat.Api.csproj
dotnet user-secrets set "Gemini:ApiKey" "YOUR_GEMINI_API_KEY" --project src/PrivateDocChat.Api/PrivateDocChat.Api.csproj
```

```powershell
# Windows PowerShell (starts API on :5155 and Vite on :5173)
.\start.ps1

# Linux / macOS / WSL2
./start.sh
```

### Automated Tests

```powershell
dotnet test tests/PrivateDocChat.Tests/PrivateDocChat.Tests.csproj
```

---

## 2. How It Works

The application is structured as a single ASP.NET Core 10 monolith (`src/PrivateDocChat.Api/`) serving a React/TypeScript SPA (`client/`) and backed by PostgreSQL + `pgvector`.

1. **Cookie-Only Identity (`Auth/AuthEndpoints.cs`, `Auth/CurrentUserAccessor.cs`)**
   - Passwords are hashed using ASP.NET Core `PasswordHasher<User>`.
   - Sign-in issues an `HttpOnly`, `SameSite=Lax` cookie (`pdc_auth`), with `UseForwardedHeaders()` configured for reverse-proxy TLS termination in cloud deployments.
   - Every protected route resolves `UserId` solely from `ClaimTypes.NameIdentifier` on the authenticated cookie principal—never from request bodies, query strings, or URLs.
2. **Multi-Chat & Tenant Data Isolation (`Data/AppDbContext.cs`, `Chat/ChatEndpoints.cs`)**
   - Users can create, rename, and delete independent chats (`/api/chats`). Each chat owns its own documents and message history (`chat_id`).
   - `user_id` and `chat_id` are stored directly on `documents`, `document_versions`, `document_chunks`, `chat_messages`, and `message_citations`.
   - EF Core global query filters (`_currentUser.UserId != null && x.UserId == _currentUser.UserId`) act as defense-in-depth alongside explicit `.Where(x => x.UserId == userId && x.ChatId == chatId)` predicates and parameterized raw SQL filters.
3. **Document Ingestion & Versioning (`Documents/DocumentProcessor.cs`, `Documents/DocumentEndpoints.cs`)**
   - Extracts UTF-8 text from `.txt`/`.md` and layout-aware page text from `.pdf` via `PdfPig` (`page.GetWords()` grouped into visual rows with `|` column separators for tables, validating `%PDF-` signature, rejecting encrypted/corrupt PDFs with `400`, and capping at 200 pages).
   - Chunks line-by-line without splitting table rows across boundaries, preserves `page_number` per chunk, and embeds chunks in batches (`:batchEmbedContents`, `gemini-embedding-2`, 768 dimensions) into `pgvector`.
   - Uploading a replacement version (`POST /api/chats/{chatId}/documents/{id}/versions`) runs inside an ACID transaction: prior versions flip to `is_current = false`, the new version is inserted with `is_current = true` (enforced by a filtered unique index `WHERE is_current = true`), and `documents.current_version_id` updates atomically.
4. **Grounded Retrieval & Server-Side Citation Verification (`Chat/RagService.cs`, `Gemini/GeminiClient.cs`)**
   - Parameterized raw SQL queries exact `pgvector` cosine distance (`<=>`) filtering `user_id = @userId`, `chat_id = @chatId`, `v.is_current = TRUE`, and `d.current_version_id = v.id`. Exact vector search avoids approximate-index recall misses under strict per-user/per-chat filtering.
   - If zero chunks qualify within the distance threshold (`0.85`), the API immediately returns `"not found"` without invoking generation.
   - Retrieved chunks are wrapped in escaped `<document_excerpt>` data delimiters with `page` metadata, a strict `systemInstruction`, and **zero tools** (`tools`/`toolConfig` omitted). Transient upstream `429`/`503` errors retry with exponential backoff and fail over across configured Flash models.
   - `RagService.VerifyModelReply` inspects the structured JSON output and accepts an answer **only** if every citation references a `chunkId` returned for `(userId, chatId, currentVersion)` and its `quote` (whitespace-normalized) is an actual substring of that chunk's stored text. Otherwise, the server discards the model output and returns `"not found"` (and citations surface document title, version, PDF page number, and quote in the UI).
5. **Cascade Deletion & Data Hygiene**
   - Deleting a document (`DELETE /api/chats/{chatId}/documents/{id}`) or deleting a chat (`DELETE /api/chats/{chatId}`) removes stored version files on disk, `document_chunks` (and vectors), `document_versions`, `documents`, quoting `chat_messages`, and `message_citations`.
   - `appsettings.json` holds zero secrets; `EnableSensitiveDataLogging(false)` is enforced; document text, quotes, and user prompts are never logged.

---

## 3. Decisions & Trade-Offs

### Core Decision: Server-Verified Citations Over Streaming

The decision I'd defend hardest is refusing to stream LLM tokens and instead gating every answer behind synchronous, server-side citation verification—falling back to `"not found"` on any mismatch.

In enterprise SaaS, users make real operational and financial decisions from the UI. Streaming partial tokens looks snappy, but once a hallucinated number renders on screen, the user has already been misled.

In `RagService.VerifyModelReply`, the server treats model output as untrusted: Gemini receives zero tools, returns structured JSON, and the backend verifies in C# that every cited `chunkId` came from that user's current-version SQL query and that the exact quote appears inside that stored chunk. If the model omits citations, fabricates an ID, or alters a quote, the server discards the answer and returns `"not found"`. This trades ~1–2 seconds of extra latency and occasional false negatives on paraphrased answers for a guarantee that no ungrounded claim is ever persisted or shown as verified truth.

| Decision                                                                          | Alternative Considered                          | Rationale & Trade-Off                                                                                                                                                                                                                                                                   |
| :-------------------------------------------------------------------------------- | :---------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Single ASP.NET Core monolith + PostgreSQL/`pgvector`**                          | Separate Python API + dedicated vector database | Keeps auth, ACID version transactions, chat state, and vector search in one deployable service and one database. Trade-off: upload/embedding shares compute with web API requests instead of scaling separately.                                                                        |
| **Server-side verbatim quote check (no streaming)**                               | Streaming tokens directly to the UI (`SSE`)     | Users rely on answers for real decisions, so the server validates every `chunkId` and `quote` before returning or saving an answer—defaulting to `"not found"` on any mismatch. Trade-off: higher response latency and occasional false negatives if the model slightly alters wording. |
| **Denormalized `user_id` & `chat_id` + EF global filters + explicit SQL filters** | Filtering only at the parent `documents` join   | Prevents accidental cross-tenant or cross-chat leaks in raw SQL vector queries even if queries evolve. Trade-off: minor column duplication across child tables.                                                                                                                         |
| **HTTP-only cookie auth (`pdc_auth`)**                                            | JWT in `localStorage`                           | Prevents XSS token exfiltration and keeps identity strictly server-derived. Trade-off: requires same-origin / Vite dev proxy and `UseForwardedHeaders()` behind cloud load balancers.                                                                                                   |
| **Synchronous upload with `PdfPig` (`.txt`, `.md`, `.pdf`)**                      | Background worker + OCR pipeline                | Zero native binary dependencies and immediate validation errors if a PDF lacks a text layer. Trade-off: large PDFs block the upload HTTP call while generating embeddings, and scanned image PDFs are rejected.                                                                         |

---

## 4. What I Chose Not to Build (and Why)

- **Admin & User Roles (RBAC / Tenant Management Dashboard)**: Omitted an `Admin` role with user-management, org-wide audit views, or cross-user quota controls. In v1, every account owns a strictly isolated private workspace (`user_id` filter on every query), avoiding multi-level authorization bugs until shared organizational workspaces are required.
- **Background Job Queue for Ingestion (Hangfire / RabbitMQ / Service Bus)**: Chunking and embedding currently execute synchronously during upload so the app deploys as one monolith with zero extra worker processes or broker dependencies.
- **Enterprise SSO (OIDC / SAML) & Password Reset Flows**: Built lightweight email/password cookie auth with `PasswordHasher<User>` so reviewers can register and test immediately without external IdP.
- **CI/CD Pipeline & Automated Security Gates (GitHub Actions + Trivy/SAST)**: Focused on reproducible container builds (`Dockerfile` + `docker-compose.yml`) and rule-enforcement tests (`tests/PrivateDocChat.Tests`) rather than multi-stage CI automation first.

---

## 5. Biggest Risks in This Product

1. **Quoted Text Misinterpretation**: Substring verification proves a quoted phrase exists verbatim in the cited chunk, not that the surrounding answer sentence didn't misread a negation, condition, or table column. Conversely, minor punctuation differences from the model can cause valid answers to fall back to `"not found"`.
2. **Gemini Free-Tier Data Usage & Quota Limits**: When running on a Gemini free-tier API key, submitted prompts and retrieved document excerpts may be used by Google to improve products (noted in the upload UI), and free-tier RPM/RPD limits can surface transient `429`/`503` responses.
3. **Indirect Prompt Injection**: Adversarial instructions inside uploaded documents are isolated inside escaped `<document_excerpt>` delimiters with zero model tools—this reduces injection risk, rather than eliminating it completely.
4. **Database Backup Retention After Delete**: Application-level deletion removes files, chunks, vectors, and quoting messages immediately from active tables and disk, but managed database backups/snapshots (such as Neon point-in-time recovery) can retain deleted rows until backup retention expires.
5. **Free Hosting Cold Starts & Ephemeral Disk**: Render's free tier sleeps after ~15 minutes of inactivity (causing ~30–60s cold starts), and without a persistent disk mount, raw files in `/tmp/uploads` reset on container restart while chunks and embeddings persist in Neon.
6. **Scanned Image-Only PDFs**: Because `PdfPig` extracts embedded text without OCR, scanned PDFs return a `400` ("No extractable text found").

---

## Supporting Docs

- Rules & AI setup: [AGENTS.md](AGENTS.md) and [AI_SETUP.md](AI_SETUP.md)
- Demo walkthrough & core decision defense: [VIDEO_TRANSCRIPT.md](VIDEO_TRANSCRIPT.md)
