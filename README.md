# Private Document Chat (RAG)

A multi-tenant private document Q&A application built for high-trust decision making. Users upload private `.txt`, `.md`, and `.pdf` documents, manage document versions, and ask questions that must be backed by **server-verified verbatim citations**—otherwise the system returns **`not found`**.

---

## 1. How to Run It

### Option A: One Command with Docker Compose (Recommended for Reviewers)
Starts PostgreSQL 18 + `pgvector`, initializes the schema (`scripts/init-postgres.sql`), builds the React frontend into `wwwroot`, and runs the ASP.NET Core 10 monolith on **`http://localhost:8080`**:

```bash
cp .env.example .env
# Edit .env with a local Postgres password and your Gemini API key
docker compose up --build
```

### Option B: One Command Locally (Without Docker)
Prerequisites: [.NET 10 SDK](https://dotnet.microsoft.com/), Node.js 22+, PostgreSQL with `pgvector` (`scripts/init-postgres.sql`), and a Gemini API key.

Configure secrets via `dotnet user-secrets` (never commit secrets):
```powershell
dotnet user-secrets set "ConnectionStrings:Default" "Host=localhost;Port=5432;Database=private_doc_chat;Username=postgres;Password=YOUR_PASSWORD" --project src/PrivateDocChat.Api/PrivateDocChat.Api.csproj
dotnet user-secrets set "Gemini:ApiKey" "YOUR_GEMINI_API_KEY" --project src/PrivateDocChat.Api/PrivateDocChat.Api.csproj
```

Start both API (`http://localhost:5155`) and Vite dev server (`http://localhost:5173`):
```powershell
# Windows PowerShell
.\start.ps1

# Linux / macOS / WSL2
./start.sh
```

### Run Automated Tests
```powershell
dotnet test tests/PrivateDocChat.Tests/PrivateDocChat.Tests.csproj
```

---

## 2. How It Works

### Architecture
Single ASP.NET Core 10 monolith (`src/PrivateDocChat.Api/`) + React/TypeScript/Vite/Tailwind SPA (`client/`) + xUnit test suite (`tests/PrivateDocChat.Tests/`).

1. **Cookie-Only Authentication (`Auth/AuthEndpoints.cs`, `Auth/CurrentUserAccessor.cs`)**
   - Passwords are hashed with ASP.NET Core `PasswordHasher<User>`.
   - Sign-in sets an `HttpOnly`, `SameSite=Lax` cookie (`pdc_auth`).
   - Every endpoint resolves `UserId` solely from `ClaimTypes.NameIdentifier` on the authenticated cookie principal—never from request bodies, query strings, or route parameters.
2. **Tenant Isolation & Versioning (`Data/AppDbContext.cs`, `Documents/DocumentEndpoints.cs`)**
   - `user_id` is stored directly on `documents`, `document_versions`, `document_chunks`, `chat_messages`, and `message_citations`.
   - EF Core applies global query filters (`x => _currentUser.UserId != null && x.UserId == _currentUser.UserId`) across all user-owned entities, reinforced by explicit `.Where(x => x.UserId == userId)` filters and parameterized raw SQL filters.
   - Uploading a new version (`POST /api/documents/{id}/versions`) atomically sets prior `DocumentVersion.IsCurrent = false`, inserts the new version with `IsCurrent = true` (guarded by a filtered unique index `WHERE is_current = true`), and updates `Document.CurrentVersionId`.
3. **Ingestion & Embedding (`Documents/DocumentProcessor.cs`, `Gemini/GeminiClient.cs`)**
   - Extracts UTF-8 text from `.txt`/`.md` and page text from `.pdf` via `PdfPig`, splits text into overlapping ~900-character chunks on natural boundaries, and embeds each chunk with Gemini `gemini-embedding-2` (`taskType: "RETRIEVAL_DOCUMENT"`, `outputDimensionality: 768`) stored in `pgvector` (`vector(768)`).
4. **Grounded Retrieval & Server-Side Verification (`Chat/RagService.cs`)**
   - Embeds the user's question (`taskType: "RETRIEVAL_QUERY"`).
   - Executes parameterized raw pgvector SQL (`<=>` cosine distance) joining `document_chunks`, `document_versions`, and `documents`, filtering `user_id = @userId` on all three tables plus `v.is_current = TRUE` and `d.current_version_id = v.id`.
   - If zero chunks qualify within the distance threshold (`0.85`), immediately returns `"not found"` without calling the generation model.
   - Sends retrieved chunks wrapped in escaped `<document_excerpt>` data delimiters to Gemini `gemini-3.8-flash` (`temperature: 0`, strict JSON `responseSchema`, **no tools/functionDeclarations**).
   - `RagService.VerifyModelReply` verifies every returned citation against the retrieved chunk set: `chunkId` must belong to the caller's retrieved current-version chunks, and `quote` (whitespace-normalized) must exist as a substring inside that chunk's stored text. If any citation fails verification or citations are empty, the server discards the model output and returns `"not found"`.
5. **Complete Deletion (`DELETE /api/documents/{id}`)**
   - Inside a transaction, deletes any `ChatMessage` rows that cite the document (and their `MessageCitation` rows), all `DocumentChunk` rows (and embeddings), all `DocumentVersion` rows, and the `Document` row, then deletes all version files on disk.
6. **Secret & Logging Hygiene**
   - `appsettings.json` stores only empty placeholders; `EnableSensitiveDataLogging(false)` is enforced; document text, quotes, and prompts are never logged.

---

## 3. Key Decisions & Trade-Offs

| Decision | Alternative Considered | Why This Choice & Trade-Off |
| :--- | :--- | :--- |
| **Single ASP.NET Core monolith + PostgreSQL/`pgvector`** | Separate Python RAG microservice + Pinecone/Qdrant | Keeps auth, transactions, document versions, and vector search in one ACID database. Trade-off: less independent scaling of ingestion workers vs a dedicated queue/service. |
| **Server-side verbatim quote verification before returning any answer** | Streaming tokens directly from Gemini (`SSE`) | Because users make real decisions from answers, we buffer the structured JSON response and reject ungrounded or misquoted claims to `"not found"` before rendering. Trade-off: higher time-to-first-byte and occasional false negatives if the model paraphrases a quote. |
| **Denormalized `user_id` on every table + EF global filters + explicit SQL filters** | Filtering only via `JOIN documents` or relying on EF filters alone | Defense-in-depth guarantees raw SQL vector queries cannot leak cross-tenant chunks even if a join changes. Trade-off: slight schema redundancy (`user_id` repeated on child tables). |
| **Cookie authentication (`HttpOnly`, `SameSite=Lax`)** | JWT stored in `localStorage` | Eliminates XSS token theft from `localStorage` and enforces server-derived identity cleanly. Trade-off: requires same-origin / Vite proxy in dev and CSRF care if cross-origin endpoints are added later. |
| **Plain `.txt`/`.md`/`.pdf` (`PdfPig`) synchronous upload** | OCR pipeline (`Tesseract`) + background job queue | Minimal dependencies, predictable behavior, immediate feedback when a PDF has no text layer. Trade-off: scanned image-only PDFs are rejected rather than OCR'd, and very large documents block the upload HTTP request while embedding. |

---

## 4. What I Chose Not to Build (and Why)

- **Streaming LLM responses**: Streaming partial text makes it impossible to guarantee server-verified citations before the user reads an ungrounded claim.
- **Multi-turn conversational query rewriting / chat memory injection**: Feeding prior chat turns back into retrieval weakens strict grounding and risks propagating earlier context after a document version update or deletion.
- **OCR for scanned PDFs**: Adding native OCR binaries (`Tesseract`/image rasterizers) adds heavy deployment complexity outside the minimal monolith constraint.
- **Hybrid BM25 + cross-encoder reranking**: pgvector cosine search over overlapping chunks is simple, auditable, and sufficient for initial accuracy without extra infrastructure.
- **Shared folders / team RBAC**: Strict single-owner isolation (`user_id`) eliminates complex permission-inheritance bugs in raw vector SQL.

---

## 5. Biggest Risks in This Product

1. **False-positive trust in partial quotes vs false-negative `"not found"`**: Substring verification proves a quote *exists* in the cited chunk, not that the model's synthesis didn't subtly invert a negation or combine two clauses misleadingly. Conversely, strict verbatim matching rejects valid answers if the model slightly alters punctuation.
2. **Indirect prompt injection inside uploaded documents**: Even with zero tools and `<document_excerpt>` escaping, adversarial text inside a user's own PDF could attempt to steer the answer wording while still attaching a technically valid quote from the same chunk.
3. **Synchronous embedding timeouts & API rate limits**: Large PDFs generate many sequential `:embedContent` calls during the upload request; without batching or background jobs, large uploads can hit HTTP timeouts or Gemini rate limits.
4. **Vector index scaling (`HNSW` / `IVFFlat`)**: For small-to-medium private libraries exact scan with `user_id` filtering is fast and exact, but at large chunk volumes an `HNSW` index + selective pre-filtering must be tuned so `LIMIT @topK` doesn't under-return when filtering by `user_id` and `is_current`.
5. **Scanned PDFs without embedded text**: Users uploading image-based PDFs receive a `400` ("No extractable text found") rather than OCR extraction.

---

## Supporting Docs
- Rules & AI setup: [AGENTS.md](AGENTS.md) and [AI_SETUP.md](AI_SETUP.md)
- Demo walkthrough: [DEMO_SCRIPT.md](DEMO_SCRIPT.md)
