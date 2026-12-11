using Microsoft.EntityFrameworkCore;
using PrivateDocChat.Api.Auth;
using PrivateDocChat.Api.Data;
using PrivateDocChat.Api.Documents;
using PrivateDocChat.Api.Gemini;

namespace PrivateDocChat.Api.Chat;

public sealed record CreateChatRequest(string? Title);
public sealed record RenameChatRequest(string Title);

public sealed record ChatSummaryDto(
    Guid Id,
    string Title,
    int DocumentCount,
    int MessageCount,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt);

public sealed record ChatRequest(string Question);

public sealed record CitationDto(
    Guid DocumentId,
    Guid DocumentVersionId,
    Guid ChunkId,
    string DocumentTitle,
    int VersionNumber,
    int? PageNumber,
    string Quote);

public sealed record ChatMessageDto(
    Guid Id,
    Guid ChatId,
    string Role,
    string Content,
    bool IsNotFound,
    DateTimeOffset CreatedAt,
    IReadOnlyList<CitationDto> Citations);

public static class ChatEndpoints
{
    public static IEndpointRouteBuilder MapChatEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/chats").RequireAuthorization();

        group.MapGet("/", async (
            ICurrentUserAccessor currentUser,
            AppDbContext db,
            CancellationToken ct) =>
        {
            var userId = currentUser.GetRequiredUserId();

            var chats = await db.Chats
                .AsNoTracking()
                .Where(c => c.UserId == userId)
                .OrderByDescending(c => c.UpdatedAt)
                .Select(c => new ChatSummaryDto(
                    c.Id,
                    c.Title,
                    c.Documents.Count(d => d.UserId == userId),
                    c.Messages.Count(m => m.UserId == userId),
                    c.CreatedAt,
                    c.UpdatedAt))
                .ToListAsync(ct);

            return Results.Ok(chats);
        });

        group.MapPost("/", async (
            CreateChatRequest? request,
            ICurrentUserAccessor currentUser,
            AppDbContext db,
            CancellationToken ct) =>
        {
            var userId = currentUser.GetRequiredUserId();
            var rawTitle = (request?.Title ?? string.Empty).Trim();
            var title = string.IsNullOrWhiteSpace(rawTitle)
                ? "New Chat"
                : rawTitle.Length > 200 ? rawTitle[..200] : rawTitle;

            var now = DateTimeOffset.UtcNow;
            var chat = new Data.Chat
            {
                Id = Guid.NewGuid(),
                UserId = userId,
                Title = title,
                CreatedAt = now,
                UpdatedAt = now
            };

            db.Chats.Add(chat);
            await db.SaveChangesAsync(ct);

            return Results.Created($"/api/chats/{chat.Id}", new ChatSummaryDto(
                chat.Id,
                chat.Title,
                0,
                0,
                chat.CreatedAt,
                chat.UpdatedAt));
        });

        group.MapPatch("/{chatId:guid}", async (
            Guid chatId,
            RenameChatRequest request,
            ICurrentUserAccessor currentUser,
            AppDbContext db,
            CancellationToken ct) =>
        {
            var userId = currentUser.GetRequiredUserId();
            var title = (request.Title ?? string.Empty).Trim();
            if (string.IsNullOrWhiteSpace(title))
            {
                return Results.BadRequest(new { error = "Chat title is required." });
            }

            var chat = await db.Chats.FirstOrDefaultAsync(c => c.Id == chatId && c.UserId == userId, ct);
            if (chat is null)
            {
                return Results.NotFound();
            }

            chat.Title = title.Length > 200 ? title[..200] : title;
            chat.UpdatedAt = DateTimeOffset.UtcNow;
            await db.SaveChangesAsync(ct);

            var docCount = await db.Documents.CountAsync(d => d.UserId == userId && d.ChatId == chatId, ct);
            var msgCount = await db.ChatMessages.CountAsync(m => m.UserId == userId && m.ChatId == chatId, ct);

            return Results.Ok(new ChatSummaryDto(
                chat.Id,
                chat.Title,
                docCount,
                msgCount,
                chat.CreatedAt,
                chat.UpdatedAt));
        });

        group.MapDelete("/{chatId:guid}", async (
            Guid chatId,
            ICurrentUserAccessor currentUser,
            AppDbContext db,
            ILoggerFactory loggerFactory,
            CancellationToken ct) =>
        {
            var logger = loggerFactory.CreateLogger("PrivateDocChat.Chats");
            var userId = currentUser.GetRequiredUserId();

            var chat = await db.Chats.FirstOrDefaultAsync(c => c.Id == chatId && c.UserId == userId, ct);
            if (chat is null)
            {
                return Results.NotFound();
            }

            var storagePaths = await db.DocumentVersions
                .Where(v => v.UserId == userId && v.ChatId == chatId)
                .Select(v => v.StoragePath)
                .ToListAsync(ct);

            await using var tx = await db.Database.BeginTransactionAsync(ct);

            var citations = await db.MessageCitations
                .Where(c => c.UserId == userId && c.ChatId == chatId)
                .ToListAsync(ct);
            db.MessageCitations.RemoveRange(citations);

            var messages = await db.ChatMessages
                .Where(m => m.UserId == userId && m.ChatId == chatId)
                .ToListAsync(ct);
            db.ChatMessages.RemoveRange(messages);

            var chunks = await db.DocumentChunks
                .Where(c => c.UserId == userId && c.ChatId == chatId)
                .ToListAsync(ct);
            db.DocumentChunks.RemoveRange(chunks);

            var versions = await db.DocumentVersions
                .Where(v => v.UserId == userId && v.ChatId == chatId)
                .ToListAsync(ct);
            db.DocumentVersions.RemoveRange(versions);

            var docs = await db.Documents
                .Where(d => d.UserId == userId && d.ChatId == chatId)
                .ToListAsync(ct);
            db.Documents.RemoveRange(docs);

            db.Chats.Remove(chat);

            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);

            DocumentFileStore.DeleteFiles(storagePaths);
            logger.LogInformation("Deleted chat {ChatId} and {FileCount} stored version files.", chatId, storagePaths.Count);

            return Results.NoContent();
        });

        group.MapGet("/{chatId:guid}/messages", async (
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

            var messages = await db.ChatMessages
                .AsNoTracking()
                .Where(m => m.UserId == userId && m.ChatId == chatId)
                .OrderBy(m => m.CreatedAt)
                .Select(m => new ChatMessageDto(
                    m.Id,
                    m.ChatId,
                    m.Role,
                    m.Content,
                    m.IsNotFound,
                    m.CreatedAt,
                    m.Citations
                        .Where(c => c.UserId == userId && c.ChatId == chatId)
                        .Select(c => new CitationDto(
                            c.DocumentId,
                            c.DocumentVersionId,
                            c.ChunkId,
                            c.DocumentTitle,
                            c.VersionNumber,
                            c.PageNumber,
                            c.Quote))
                        .ToList()))
                .ToListAsync(ct);

            return Results.Ok(messages);
        });

        group.MapPost("/{chatId:guid}/ask", async (
            Guid chatId,
            ChatRequest request,
            ICurrentUserAccessor currentUser,
            AppDbContext db,
            RagService ragService,
            CancellationToken ct) =>
        {
            var userId = currentUser.GetRequiredUserId();
            var chat = await db.Chats.FirstOrDefaultAsync(c => c.Id == chatId && c.UserId == userId, ct);
            if (chat is null)
            {
                return Results.NotFound();
            }

            var question = (request.Question ?? string.Empty).Trim();
            if (string.IsNullOrWhiteSpace(question))
            {
                return Results.BadRequest(new { error = "Question is required." });
            }

            if (question.Length > 2000)
            {
                return Results.BadRequest(new { error = "Question exceeds 2000 character limit." });
            }

            GroundedChatResult result;
            try
            {
                result = await ragService.AskAsync(userId, chatId, question, ct);
            }
            catch (GeminiTransientException ex)
            {
                var statusCode = ex.StatusCode == StatusCodes.Status429TooManyRequests
                    ? StatusCodes.Status429TooManyRequests
                    : StatusCodes.Status503ServiceUnavailable;
                var message = ex.StatusCode == StatusCodes.Status429TooManyRequests
                    ? "AI model rate limit or daily free-tier quota reached (429). Please try again shortly."
                    : "AI model service is temporarily busy (503). Please try again in a moment.";
                return Results.Json(new { error = message }, statusCode: statusCode);
            }

            var now = DateTimeOffset.UtcNow;

            var userMsg = new ChatMessage
            {
                Id = Guid.NewGuid(),
                UserId = userId,
                ChatId = chatId,
                Role = "user",
                Content = question,
                IsNotFound = false,
                CreatedAt = now
            };

            var assistantMsgId = Guid.NewGuid();
            var assistantMsg = new ChatMessage
            {
                Id = assistantMsgId,
                UserId = userId,
                ChatId = chatId,
                Role = "assistant",
                Content = result.Answer,
                IsNotFound = result.IsNotFound,
                CreatedAt = now.AddMilliseconds(1),
                Citations = result.Citations.Select(c => new MessageCitation
                {
                    Id = Guid.NewGuid(),
                    UserId = userId,
                    ChatId = chatId,
                    ChatMessageId = assistantMsgId,
                    DocumentId = c.DocumentId,
                    DocumentVersionId = c.DocumentVersionId,
                    ChunkId = c.ChunkId,
                    DocumentTitle = c.DocumentTitle,
                    VersionNumber = c.VersionNumber,
                    PageNumber = c.PageNumber,
                    Quote = c.Quote
                }).ToList()
            };

            db.ChatMessages.Add(userMsg);
            db.ChatMessages.Add(assistantMsg);
            chat.UpdatedAt = now;
            await db.SaveChangesAsync(ct);

            return Results.Ok(new ChatMessageDto(
                assistantMsg.Id,
                assistantMsg.ChatId,
                assistantMsg.Role,
                assistantMsg.Content,
                assistantMsg.IsNotFound,
                assistantMsg.CreatedAt,
                assistantMsg.Citations.Select(c => new CitationDto(
                    c.DocumentId,
                    c.DocumentVersionId,
                    c.ChunkId,
                    c.DocumentTitle,
                    c.VersionNumber,
                    c.PageNumber,
                    c.Quote)).ToList()));
        });

        return app;
    }
}
