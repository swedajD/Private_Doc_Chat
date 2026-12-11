using Microsoft.EntityFrameworkCore;
using PrivateDocChat.Api.Auth;
using PrivateDocChat.Api.Data;
using PrivateDocChat.Api.Gemini;

namespace PrivateDocChat.Api.Chat;

public sealed record ChatRequest(string Question);

public sealed record CitationDto(
    Guid DocumentId,
    Guid DocumentVersionId,
    Guid ChunkId,
    string DocumentTitle,
    int VersionNumber,
    string Quote);

public sealed record ChatMessageDto(
    Guid Id,
    string Role,
    string Content,
    bool IsNotFound,
    DateTimeOffset CreatedAt,
    IReadOnlyList<CitationDto> Citations);

public static class ChatEndpoints
{
    public static IEndpointRouteBuilder MapChatEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/chat").RequireAuthorization();

        group.MapGet("/messages", async (
            ICurrentUserAccessor currentUser,
            AppDbContext db,
            CancellationToken ct) =>
        {
            var userId = currentUser.GetRequiredUserId();

            var messages = await db.ChatMessages
                .AsNoTracking()
                .Where(m => m.UserId == userId)
                .OrderBy(m => m.CreatedAt)
                .Select(m => new ChatMessageDto(
                    m.Id,
                    m.Role,
                    m.Content,
                    m.IsNotFound,
                    m.CreatedAt,
                    m.Citations
                        .Where(c => c.UserId == userId)
                        .Select(c => new CitationDto(
                            c.DocumentId,
                            c.DocumentVersionId,
                            c.ChunkId,
                            c.DocumentTitle,
                            c.VersionNumber,
                            c.Quote))
                        .ToList()))
                .ToListAsync(ct);

            return Results.Ok(messages);
        });

        group.MapPost("/", async (
            ChatRequest request,
            ICurrentUserAccessor currentUser,
            AppDbContext db,
            RagService ragService,
            CancellationToken ct) =>
        {
            var userId = currentUser.GetRequiredUserId();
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
                result = await ragService.AskAsync(userId, question, ct);
            }
            catch (GeminiTransientException)
            {
                return Results.Json(
                    new { error = "AI model service is temporarily busy (503). Please try again in a moment." },
                    statusCode: StatusCodes.Status503ServiceUnavailable);
            }
            var now = DateTimeOffset.UtcNow;

            var userMsg = new ChatMessage
            {
                Id = Guid.NewGuid(),
                UserId = userId,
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
                Role = "assistant",
                Content = result.Answer,
                IsNotFound = result.IsNotFound,
                CreatedAt = now.AddMilliseconds(1),
                Citations = result.Citations.Select(c => new MessageCitation
                {
                    Id = Guid.NewGuid(),
                    UserId = userId,
                    ChatMessageId = assistantMsgId,
                    DocumentId = c.DocumentId,
                    DocumentVersionId = c.DocumentVersionId,
                    ChunkId = c.ChunkId,
                    DocumentTitle = c.DocumentTitle,
                    VersionNumber = c.VersionNumber,
                    Quote = c.Quote
                }).ToList()
            };

            db.ChatMessages.Add(userMsg);
            db.ChatMessages.Add(assistantMsg);
            await db.SaveChangesAsync(ct);

            return Results.Ok(new ChatMessageDto(
                assistantMsg.Id,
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
                    c.Quote)).ToList()));
        });

        return app;
    }
}
