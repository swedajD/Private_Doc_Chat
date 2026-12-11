using Microsoft.EntityFrameworkCore;
using Pgvector;
using PrivateDocChat.Api.Auth;
using PrivateDocChat.Api.Data;
using PrivateDocChat.Api.Gemini;

namespace PrivateDocChat.Api.Documents;

public sealed record DocumentSummaryDto(
    Guid Id,
    Guid ChatId,
    string Title,
    int CurrentVersionNumber,
    string FileName,
    string ContentType,
    int ChunkCount,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt);

public static class DocumentEndpoints
{
    public static IEndpointRouteBuilder MapDocumentEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/chats/{chatId:guid}/documents").RequireAuthorization();

        group.MapGet("/", async (
            Guid chatId,
            ICurrentUserAccessor currentUser,
            AppDbContext db,
            CancellationToken ct) =>
        {
            var userId = currentUser.GetRequiredUserId();
            var ownsChat = await db.Chats.AnyAsync(c => c.Id == chatId && c.UserId == userId, ct);
            if (!ownsChat)
            {
                return Results.NotFound();
            }

            var docs = await db.Documents
                .AsNoTracking()
                .Where(d => d.UserId == userId && d.ChatId == chatId)
                .OrderByDescending(d => d.UpdatedAt)
                .Select(d => new
                {
                    d.Id,
                    d.ChatId,
                    d.Title,
                    d.CreatedAt,
                    d.UpdatedAt,
                    CurrentVersion = d.Versions
                        .Where(v => v.UserId == userId && v.ChatId == chatId && v.IsCurrent)
                        .Select(v => new
                        {
                            v.VersionNumber,
                            v.FileName,
                            v.ContentType,
                            ChunkCount = v.Chunks.Count(c => c.UserId == userId && c.ChatId == chatId)
                        })
                        .FirstOrDefault()
                })
                .ToListAsync(ct);

            var result = docs
                .Where(d => d.CurrentVersion is not null)
                .Select(d => new DocumentSummaryDto(
                    d.Id,
                    d.ChatId,
                    d.Title,
                    d.CurrentVersion!.VersionNumber,
                    d.CurrentVersion.FileName,
                    d.CurrentVersion.ContentType,
                    d.CurrentVersion.ChunkCount,
                    d.CreatedAt,
                    d.UpdatedAt))
                .ToList();

            return Results.Ok(result);
        });

        group.MapPost("/", async (
            Guid chatId,
            HttpRequest request,
            ICurrentUserAccessor currentUser,
            AppDbContext db,
            DocumentFileStore fileStore,
            IGeminiClient geminiClient,
            ILoggerFactory loggerFactory,
            CancellationToken ct) =>
        {
            var logger = loggerFactory.CreateLogger("PrivateDocChat.Documents");
            var userId = currentUser.GetRequiredUserId();

            var chat = await db.Chats.FirstOrDefaultAsync(c => c.Id == chatId && c.UserId == userId, ct);
            if (chat is null)
            {
                return Results.NotFound();
            }

            if (!request.HasFormContentType)
            {
                return Results.BadRequest(new { error = "Multipart form data with a file is required." });
            }

            var form = await request.ReadFormAsync(ct);
            var file = form.Files.GetFile("file");
            if (file is null || file.Length == 0)
            {
                return Results.BadRequest(new { error = "A non-empty file is required." });
            }

            if (file.Length > DocumentProcessor.MaxFileBytes)
            {
                return Results.BadRequest(new { error = "File exceeds the 10 MB size limit." });
            }

            if (!DocumentProcessor.IsAllowedExtension(file.FileName))
            {
                return Results.BadRequest(new { error = "Only .txt, .md, and .pdf files are supported." });
            }

            var titleInput = form["title"].ToString().Trim();
            var title = string.IsNullOrWhiteSpace(titleInput)
                ? Path.GetFileNameWithoutExtension(file.FileName)
                : titleInput;

            if (string.IsNullOrWhiteSpace(title))
            {
                title = "Untitled Document";
            }

            var bytes = await ReadFileBytesAsync(file, ct);
            var text = DocumentProcessor.ExtractText(bytes, file.FileName);
            var chunks = DocumentProcessor.ChunkText(text);
            if (chunks.Count == 0)
            {
                return Results.BadRequest(new { error = "No extractable text found in document." });
            }

            List<float[]> embeddings;
            try
            {
                embeddings = await EmbedChunksAsync(geminiClient, chunks, ct);
            }
            catch (GeminiTransientException)
            {
                return Results.Json(
                    new { error = "AI embedding service is temporarily busy (503). Please try again in a moment." },
                    statusCode: StatusCodes.Status503ServiceUnavailable);
            }

            var now = DateTimeOffset.UtcNow;
            var docId = Guid.NewGuid();
            var versionId = Guid.NewGuid();
            var safeFileName = Path.GetFileName(file.FileName);
            var storagePath = await fileStore.SaveAsync(userId, docId, versionId, safeFileName, bytes, ct);

            try
            {
                await using var tx = await db.Database.BeginTransactionAsync(ct);

                var doc = new Document
                {
                    Id = docId,
                    UserId = userId,
                    ChatId = chatId,
                    Title = title.Length > 300 ? title[..300] : title,
                    CurrentVersionId = versionId,
                    CreatedAt = now,
                    UpdatedAt = now
                };

                var version = new DocumentVersion
                {
                    Id = versionId,
                    DocumentId = docId,
                    UserId = userId,
                    ChatId = chatId,
                    VersionNumber = 1,
                    FileName = safeFileName.Length > 300 ? safeFileName[..300] : safeFileName,
                    ContentType = string.IsNullOrWhiteSpace(file.ContentType) ? "application/octet-stream" : file.ContentType,
                    StoragePath = storagePath,
                    Sha256 = DocumentProcessor.ComputeSha256Hex(bytes),
                    IsCurrent = true,
                    CreatedAt = now
                };

                var chunkEntities = chunks.Select((chunkText, idx) => new DocumentChunk
                {
                    Id = Guid.NewGuid(),
                    DocumentId = docId,
                    DocumentVersionId = versionId,
                    UserId = userId,
                    ChatId = chatId,
                    ChunkIndex = idx,
                    Content = chunkText,
                    Embedding = new Vector(embeddings[idx]),
                    CreatedAt = now
                }).ToList();

                db.Documents.Add(doc);
                db.DocumentVersions.Add(version);
                db.DocumentChunks.AddRange(chunkEntities);
                chat.UpdatedAt = now;

                await db.SaveChangesAsync(ct);
                await tx.CommitAsync(ct);

                logger.LogInformation("Created document {DocumentId} in chat {ChatId} with {ChunkCount} chunks.", doc.Id, chatId, chunkEntities.Count);

                return Results.Created($"/api/chats/{chatId}/documents/{doc.Id}", new DocumentSummaryDto(
                    doc.Id,
                    doc.ChatId,
                    doc.Title,
                    version.VersionNumber,
                    version.FileName,
                    version.ContentType,
                    chunkEntities.Count,
                    doc.CreatedAt,
                    doc.UpdatedAt));
            }
            catch
            {
                DocumentFileStore.DeleteFiles([storagePath]);
                throw;
            }
        }).DisableAntiforgery();

        group.MapPost("/{id:guid}/versions", async (
            Guid chatId,
            Guid id,
            HttpRequest request,
            ICurrentUserAccessor currentUser,
            AppDbContext db,
            DocumentFileStore fileStore,
            IGeminiClient geminiClient,
            ILoggerFactory loggerFactory,
            CancellationToken ct) =>
        {
            var logger = loggerFactory.CreateLogger("PrivateDocChat.Documents");
            var userId = currentUser.GetRequiredUserId();

            var doc = await db.Documents
                .FirstOrDefaultAsync(d => d.Id == id && d.ChatId == chatId && d.UserId == userId, ct);

            if (doc is null)
            {
                return Results.NotFound();
            }

            var chat = await db.Chats.FirstOrDefaultAsync(c => c.Id == chatId && c.UserId == userId, ct);
            if (chat is null)
            {
                return Results.NotFound();
            }

            if (!request.HasFormContentType)
            {
                return Results.BadRequest(new { error = "Multipart form data with a file is required." });
            }

            var form = await request.ReadFormAsync(ct);
            var file = form.Files.GetFile("file");
            if (file is null || file.Length == 0)
            {
                return Results.BadRequest(new { error = "A non-empty file is required." });
            }

            if (file.Length > DocumentProcessor.MaxFileBytes)
            {
                return Results.BadRequest(new { error = "File exceeds the 10 MB size limit." });
            }

            if (!DocumentProcessor.IsAllowedExtension(file.FileName))
            {
                return Results.BadRequest(new { error = "Only .txt, .md, and .pdf files are supported." });
            }

            var bytes = await ReadFileBytesAsync(file, ct);
            var text = DocumentProcessor.ExtractText(bytes, file.FileName);
            var chunks = DocumentProcessor.ChunkText(text);
            if (chunks.Count == 0)
            {
                return Results.BadRequest(new { error = "No extractable text found in document." });
            }

            List<float[]> embeddings;
            try
            {
                embeddings = await EmbedChunksAsync(geminiClient, chunks, ct);
            }
            catch (GeminiTransientException)
            {
                return Results.Json(
                    new { error = "AI embedding service is temporarily busy (503). Please try again in a moment." },
                    statusCode: StatusCodes.Status503ServiceUnavailable);
            }

            var now = DateTimeOffset.UtcNow;
            var newVersionId = Guid.NewGuid();
            var safeFileName = Path.GetFileName(file.FileName);
            var storagePath = await fileStore.SaveAsync(userId, doc.Id, newVersionId, safeFileName, bytes, ct);

            try
            {
                await using var tx = await db.Database.BeginTransactionAsync(ct);

                var previousVersions = await db.DocumentVersions
                    .Where(v => v.DocumentId == doc.Id && v.ChatId == chatId && v.UserId == userId)
                    .ToListAsync(ct);

                var nextVersionNumber = previousVersions.Count == 0
                    ? 1
                    : previousVersions.Max(v => v.VersionNumber) + 1;

                foreach (var prev in previousVersions.Where(v => v.IsCurrent))
                {
                    prev.IsCurrent = false;
                }

                await db.SaveChangesAsync(ct);

                var newVersion = new DocumentVersion
                {
                    Id = newVersionId,
                    DocumentId = doc.Id,
                    UserId = userId,
                    ChatId = chatId,
                    VersionNumber = nextVersionNumber,
                    FileName = safeFileName.Length > 300 ? safeFileName[..300] : safeFileName,
                    ContentType = string.IsNullOrWhiteSpace(file.ContentType) ? "application/octet-stream" : file.ContentType,
                    StoragePath = storagePath,
                    Sha256 = DocumentProcessor.ComputeSha256Hex(bytes),
                    IsCurrent = true,
                    CreatedAt = now
                };

                var chunkEntities = chunks.Select((chunkText, idx) => new DocumentChunk
                {
                    Id = Guid.NewGuid(),
                    DocumentId = doc.Id,
                    DocumentVersionId = newVersionId,
                    UserId = userId,
                    ChatId = chatId,
                    ChunkIndex = idx,
                    Content = chunkText,
                    Embedding = new Vector(embeddings[idx]),
                    CreatedAt = now
                }).ToList();

                db.DocumentVersions.Add(newVersion);
                db.DocumentChunks.AddRange(chunkEntities);
                doc.CurrentVersionId = newVersionId;
                doc.UpdatedAt = now;
                chat.UpdatedAt = now;

                await db.SaveChangesAsync(ct);
                await tx.CommitAsync(ct);

                logger.LogInformation(
                    "Uploaded version {VersionNumber} for document {DocumentId} in chat {ChatId} with {ChunkCount} chunks.",
                    newVersion.VersionNumber,
                    doc.Id,
                    chatId,
                    chunkEntities.Count);

                return Results.Ok(new DocumentSummaryDto(
                    doc.Id,
                    doc.ChatId,
                    doc.Title,
                    newVersion.VersionNumber,
                    newVersion.FileName,
                    newVersion.ContentType,
                    chunkEntities.Count,
                    doc.CreatedAt,
                    doc.UpdatedAt));
            }
            catch
            {
                DocumentFileStore.DeleteFiles([storagePath]);
                throw;
            }
        }).DisableAntiforgery();

        group.MapDelete("/{id:guid}", async (
            Guid chatId,
            Guid id,
            ICurrentUserAccessor currentUser,
            AppDbContext db,
            ILoggerFactory loggerFactory,
            CancellationToken ct) =>
        {
            var logger = loggerFactory.CreateLogger("PrivateDocChat.Documents");
            var userId = currentUser.GetRequiredUserId();

            var doc = await db.Documents
                .FirstOrDefaultAsync(d => d.Id == id && d.ChatId == chatId && d.UserId == userId, ct);

            if (doc is null)
            {
                return Results.NotFound();
            }

            var storagePaths = await db.DocumentVersions
                .Where(v => v.DocumentId == id && v.ChatId == chatId && v.UserId == userId)
                .Select(v => v.StoragePath)
                .ToListAsync(ct);

            await using var tx = await db.Database.BeginTransactionAsync(ct);

            var quotingMessageIds = await db.MessageCitations
                .Where(c => c.UserId == userId && c.ChatId == chatId && c.DocumentId == id)
                .Select(c => c.ChatMessageId)
                .Distinct()
                .ToListAsync(ct);

            if (quotingMessageIds.Count > 0)
            {
                var citationsToRemove = await db.MessageCitations
                    .Where(c => c.UserId == userId && c.ChatId == chatId && quotingMessageIds.Contains(c.ChatMessageId))
                    .ToListAsync(ct);
                db.MessageCitations.RemoveRange(citationsToRemove);

                var messagesToRemove = await db.ChatMessages
                    .Where(m => m.UserId == userId && m.ChatId == chatId && quotingMessageIds.Contains(m.Id))
                    .ToListAsync(ct);
                db.ChatMessages.RemoveRange(messagesToRemove);
            }

            var chunksToRemove = await db.DocumentChunks
                .Where(c => c.UserId == userId && c.ChatId == chatId && c.DocumentId == id)
                .ToListAsync(ct);
            db.DocumentChunks.RemoveRange(chunksToRemove);

            var versionsToRemove = await db.DocumentVersions
                .Where(v => v.UserId == userId && v.ChatId == chatId && v.DocumentId == id)
                .ToListAsync(ct);
            db.DocumentVersions.RemoveRange(versionsToRemove);

            db.Documents.Remove(doc);

            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);

            DocumentFileStore.DeleteFiles(storagePaths);
            logger.LogInformation("Deleted document {DocumentId} in chat {ChatId} and {FileCount} stored version files.", id, chatId, storagePaths.Count);

            return Results.NoContent();
        });

        return app;
    }

    private static async Task<byte[]> ReadFileBytesAsync(IFormFile file, CancellationToken ct)
    {
        await using var ms = new MemoryStream();
        await file.CopyToAsync(ms, ct);
        return ms.ToArray();
    }

    private static async Task<List<float[]>> EmbedChunksAsync(
        IGeminiClient geminiClient,
        IReadOnlyList<string> chunks,
        CancellationToken ct)
    {
        var embeddings = new List<float[]>(chunks.Count);
        foreach (var chunk in chunks)
        {
            var vector = await geminiClient.EmbedAsync(chunk, "RETRIEVAL_DOCUMENT", ct);
            embeddings.Add(vector);
        }
        return embeddings;
    }
}
