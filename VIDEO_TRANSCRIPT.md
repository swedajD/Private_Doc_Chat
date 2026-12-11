# Demo Video Walkthrough & Core Decision Defense

## Walkthrough Summary (Covered in the Demo Video)
1. **Sign-Up & Multi-Chat Workspace**: Registering an account issues an `HttpOnly` auth cookie (`pdc_auth`), and every user action is scoped to the cookie's `NameIdentifier` claim and the active chat (`chat_id`).
2. **Table-Heavy PDF Upload & Page-Number Citations**: Uploading a multi-page PDF extracts layout-aware text via `PdfPig` (preserving table rows and columns with `|` separators and `page_number`), embeds chunks in batches (`:batchEmbedContents`), and displays answers with server-verified citation cards (`Document Title · v1 · p.N · verbatim quote`).
3. **"Not Found" Guardrail**: Asking an unsupported question returns `"not found"` instead of guessing.
4. **Cross-User Isolation**: Signing up as a second user confirms zero access to the first user's chats, documents, or retrieved chunks.
5. **Document Versioning**: Uploading a newer version (`v2`) atomically marks prior versions `is_current = false`, ensuring retrieval surfaces only the latest version.
6. **Complete Deletion**: Deleting a document removes its files on disk, versions, chunks, embeddings, quoting messages, and citations in one transaction.

---

## The One Decision I'd Defend Hardest

> **Refusing to stream LLM tokens and instead gating every answer behind synchronous, server-side citation verification—falling back to `"not found"` on any mismatch.**

### Why This Trade-Off Matters
In enterprise SaaS, users make real operational and financial decisions from answers on screen. Streaming partial tokens makes the UI feel fast, but once a hallucinated number or ungrounded statement renders to the user, the damage is already done.

### How It Works in This Codebase
- In [GeminiClient.cs](src/PrivateDocChat.Api/Gemini/GeminiClient.cs), the model receives zero tools (`tools` and `toolConfig` are omitted), untrusted document excerpts wrapped in escaped `<document_excerpt>` tags, and a strict JSON `responseSchema`.
- In `RagService.VerifyModelReply` ([RagService.cs](src/PrivateDocChat.Api/Chat/RagService.cs)), the backend treats the model's JSON output as untrusted until it verifies in C# that:
  1. Every cited `chunkId` belongs to the chunks retrieved for that signed-in user's `chat_id` and `is_current = true` document versions.
  2. Every cited `quote` (whitespace-normalized) exists as an actual substring inside that stored chunk's text.
- If the model omits citations, invents a chunk ID, or alters a quote, the server discards the model response and returns `"not found"` with zero citations.

### What We Trade Away
- **~1–2 seconds of extra response latency** compared to token streaming.
- **Occasional false negatives** (`"not found"`) when the model paraphrases slightly instead of quoting verbatim.

In exchange, the system guarantees that **no ungrounded claim is ever persisted to chat history or presented to a decision-maker as verified truth**.
