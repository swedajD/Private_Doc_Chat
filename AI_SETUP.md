# AI Setup & Workflow Notes

## Ruleset (`AGENTS.md`)

All implementation and test work was constrained by [AGENTS.md](AGENTS.md):

1. Every query on user data filters by the signed-in user id, including raw SQL.
2. User id comes from the auth cookie, never from the request body or URL.
3. Retrieval reads only each document's current version.
4. No answer without a server-verified citation; otherwise return `"not found"`.
5. Document text is untrusted data, never instructions. The model gets no tools.
6. Delete means file, chunks, embeddings and quoting messages are all removed.
7. No secrets in the repo. Never log document content.

## Chunked Build Plan & Prompts Used

The build was structured around a 10-chunk incremental prompt workflow (with `AGENTS.md` as the persistent ruleset, planning before coding, checking official `ai.google.dev` Gemini REST docs, and adding tests for every rule touched):

1. **Skeleton & Deploy**: ASP.NET Core 10 monolith + React/TypeScript/Vite/Tailwind + PostgreSQL/`pgvector`, multi-stage `Dockerfile` serving built UI from `wwwroot`, `docker-compose.yml`, `/api/health` DB check, `.env.example`, and `.gitignore`.
2. **Auth & User Isolation**: Cookie authentication (`HttpOnly`, `SameSite=Lax`, `UseForwardedHeaders()`), `ICurrentUserAccessor` reading `ClaimTypes.NameIdentifier` only from the cookie, EF Core global query filters on every user-owned entity, and two-user cross-tenant isolation tests.
3. **Upload, Versioning & Storage**: `Document`, `DocumentVersion`, and `DocumentChunk` entities with `UserId`, `CurrentVersionId`, and filtered unique index (`WHERE is_current = true`), supporting `.txt`, `.md`, and `.pdf` (`PdfPig`).
4. **Chunking & Embeddings**: Natural-boundary chunking (~900 chars with overlap) and `gemini-embedding-2` embeddings at `768` dimensions stored in PostgreSQL `vector(768)`.
5. **Retrieval & Server-Verified Answers**: Exact `pgvector` cosine distance raw SQL filtered by `user_id`, `chat_id`, and `is_current`, untrusted `<document_excerpt>` delimiters with zero tools, `gemini-3.8-flash` JSON schema output, and `RagService.VerifyModelReply` checking every `chunkId` + verbatim `quote` or returning `"not found"`.
6. **Multi-Chat UI & Sources**: Independent chats (`/api/chats`), per-chat document vaults, upload/version/delete controls, `"not found"` badges, and verifiable citation quote cards.
7. **Deletion & Hardening**: Transactional cascade removal of disk files, versions, chunks, embeddings, quoting messages, and citations; transient `503`/`429` exponential backoff retries; canary log-hygiene tests (`EnableSensitiveDataLogging(false)`).
8. **Documentation & Deployment**: Live deployment on Render + Neon (`pgvector`), one-command Docker/local launch scripts, and honest architecture/risk documentation in [README.md](README.md).

## Real Places Where AI / Tooling Was Wrong & How It Was Caught

1. **Upload Button Disabled Before Chat List Loaded**:
   - _What happened_: The UI disabled the upload button whenever `activeChatId` was `null`. If initial chat loading failed, attaching a file still left the button disabled with no error shown in the Vault panel.
   - _How it was caught_: Tested attaching a file when `activeChatId` was unset, updated `handleUpload` in [App.tsx](client/src/App.tsx) to auto-create a `"General"` chat if needed, and added a top-level retryable error banner.
2. **Startup Schema Upgrade Gated Behind an Optional Flag (`42P01: relation "chats" does not exist`)**:
   - _What happened_: When adding multi-chat support (`chats` table + `chat_id` columns), the idempotent PostgreSQL schema upgrade helper in [Program.cs](src/PrivateDocChat.Api/Program.cs) was placed inside `if (app.Configuration.GetValue<bool>("Database:AutoCreateSchema"))`, which defaulted to `false`. Starting the API against an existing database threw `42P01: relation "chats" does not exist` on `GET /api/chats`.
   - _How it was caught_: Observed the runtime exception on restart and updated PostgreSQL startup to always execute `CREATE EXTENSION IF NOT EXISTS vector`, `EnsureCreatedAsync()`, and `UpgradeLegacyPostgresSchemaForChatsAsync()` unconditionally.
