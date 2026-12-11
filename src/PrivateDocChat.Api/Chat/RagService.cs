using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using NpgsqlTypes;
using Pgvector;
using PrivateDocChat.Api.Data;
using PrivateDocChat.Api.Gemini;

namespace PrivateDocChat.Api.Chat;

public sealed record RetrievedChunkRow(
    Guid ChunkId,
    Guid DocumentId,
    string DocumentTitle,
    Guid DocumentVersionId,
    int VersionNumber,
    int ChunkIndex,
    int? PageNumber,
    string Content,
    double Distance);

public sealed record VerifiedCitation(
    Guid DocumentId,
    Guid DocumentVersionId,
    Guid ChunkId,
    string DocumentTitle,
    int VersionNumber,
    int? PageNumber,
    string Quote);

public sealed record GroundedChatResult(
    string Answer,
    bool IsNotFound,
    IReadOnlyList<VerifiedCitation> Citations);

public sealed class RagService(
    AppDbContext db,
    IGeminiClient geminiClient,
    ILogger<RagService> logger)
{
    public const double DefaultMaxCosineDistance = 0.85;
    public const int DefaultTopK = 6;

    public const string PostgresVectorRetrievalSql = """
        SELECT c.id AS "ChunkId",
               c.document_id AS "DocumentId",
               d.title AS "DocumentTitle",
               c.document_version_id AS "DocumentVersionId",
               v.version_number AS "VersionNumber",
               c.chunk_index AS "ChunkIndex",
               c.page_number AS "PageNumber",
               c.content AS "Content",
               (c.embedding <=> @queryEmbedding) AS "Distance"
        FROM document_chunks c
        INNER JOIN document_versions v ON c.document_version_id = v.id
        INNER JOIN documents d ON v.document_id = d.id
        WHERE c.user_id = @userId
          AND c.chat_id = @chatId
          AND v.user_id = @userId
          AND v.chat_id = @chatId
          AND d.user_id = @userId
          AND d.chat_id = @chatId
          AND v.is_current = TRUE
          AND d.current_version_id = v.id
          AND c.embedding IS NOT NULL
        ORDER BY c.embedding <=> @queryEmbedding
        LIMIT @topK
        """;

    public async Task<IReadOnlyList<RetrievedChunkRow>> RetrieveTopChunksAsync(
        Guid userId,
        Guid chatId,
        float[] queryEmbedding,
        int topK = DefaultTopK,
        double maxCosineDistance = DefaultMaxCosineDistance,
        CancellationToken ct = default)
    {
        List<RetrievedChunkRow> rows;

        if (db.Database.IsNpgsql())
        {
            var userIdParam = new NpgsqlParameter("@userId", NpgsqlDbType.Uuid) { Value = userId };
            var chatIdParam = new NpgsqlParameter("@chatId", NpgsqlDbType.Uuid) { Value = chatId };
            var vectorParam = new NpgsqlParameter("@queryEmbedding", new Vector(queryEmbedding));
            var topKParam = new NpgsqlParameter("@topK", NpgsqlDbType.Integer) { Value = topK };

            rows = await db.Database
                .SqlQueryRaw<RetrievedChunkRow>(PostgresVectorRetrievalSql, userIdParam, chatIdParam, vectorParam, topKParam)
                .ToListAsync(ct);
        }
        else
        {
            var cmd = db.Database.GetDbConnection().CreateCommand();
            var userIdParam = cmd.CreateParameter();
            userIdParam.ParameterName = "@userId";
            userIdParam.Value = userId.ToString().ToUpperInvariant();

            var chatIdParam = cmd.CreateParameter();
            chatIdParam.ParameterName = "@chatId";
            chatIdParam.Value = chatId.ToString().ToUpperInvariant();

            var sqliteRows = await db.Database
                .SqlQueryRaw<SqliteChunkRow>(
                    """
                    SELECT c.id AS "ChunkId",
                           c.document_id AS "DocumentId",
                           d.title AS "DocumentTitle",
                           c.document_version_id AS "DocumentVersionId",
                           v.version_number AS "VersionNumber",
                           c.chunk_index AS "ChunkIndex",
                           c.page_number AS "PageNumber",
                           c.content AS "Content",
                           c.embedding AS "EmbeddingJson"
                    FROM document_chunks c
                    INNER JOIN document_versions v ON c.document_version_id = v.id
                    INNER JOIN documents d ON v.document_id = d.id
                    WHERE UPPER(c.user_id) = @userId
                      AND UPPER(c.chat_id) = @chatId
                      AND UPPER(v.user_id) = @userId
                      AND UPPER(v.chat_id) = @chatId
                      AND UPPER(d.user_id) = @userId
                      AND UPPER(d.chat_id) = @chatId
                      AND v.is_current = 1
                      AND UPPER(d.current_version_id) = UPPER(v.id)
                      AND c.embedding IS NOT NULL
                    """,
                    userIdParam,
                    chatIdParam)
                .ToListAsync(ct);

            rows = sqliteRows
                .Select(r =>
                {
                    var vec = JsonSerializer.Deserialize<float[]>(r.EmbeddingJson) ?? [];
                    var dist = ComputeCosineDistance(queryEmbedding, vec);
                    return new RetrievedChunkRow(
                        r.ChunkId,
                        r.DocumentId,
                        r.DocumentTitle,
                        r.DocumentVersionId,
                        r.VersionNumber,
                        r.ChunkIndex,
                        r.PageNumber,
                        r.Content,
                        dist);
                })
                .OrderBy(r => r.Distance)
                .Take(topK)
                .ToList();
        }

        return rows
            .Where(r => r.Distance <= maxCosineDistance)
            .ToList();
    }

    public async Task<GroundedChatResult> AskAsync(
        Guid userId,
        Guid chatId,
        string question,
        CancellationToken ct)
    {
        var queryEmbedding = await geminiClient.EmbedAsync(question, "RETRIEVAL_QUERY", ct);
        var candidates = await RetrieveTopChunksAsync(userId, chatId, queryEmbedding, DefaultTopK, DefaultMaxCosineDistance, ct);

        if (candidates.Count == 0)
        {
            logger.LogInformation("RAG retrieval found 0 qualifying chunks for chat {ChatId}.", chatId);
            return new GroundedChatResult("not found", true, []);
        }

        var promptChunks = candidates
            .Select(c => new RetrievedChunkForPrompt(c.ChunkId, c.DocumentId, c.DocumentTitle, c.VersionNumber, c.PageNumber, c.Content))
            .ToList();

        var modelReply = await geminiClient.GenerateGroundedAnswerAsync(question, promptChunks, ct);
        var verified = VerifyModelReply(modelReply, candidates);

        logger.LogInformation(
            "RAG answer processed for chat {ChatId}: CandidateChunks={CandidateCount}, IsNotFound={IsNotFound}, VerifiedCitations={CitationCount}",
            chatId,
            candidates.Count,
            verified.IsNotFound,
            verified.Citations.Count);

        return verified;
    }

    public static GroundedChatResult VerifyModelReply(
        GeminiAnswerDto modelReply,
        IReadOnlyList<RetrievedChunkRow> retrievedChunks)
    {
        if (!string.Equals(modelReply.Status, "answered", StringComparison.OrdinalIgnoreCase) ||
            string.IsNullOrWhiteSpace(modelReply.Answer) ||
            modelReply.Citations is null ||
            modelReply.Citations.Count == 0)
        {
            return new GroundedChatResult("not found", true, []);
        }

        var chunkLookup = retrievedChunks.ToDictionary(c => c.ChunkId);
        var verifiedCitations = new List<VerifiedCitation>();
        var seen = new HashSet<(Guid ChunkId, string NormalizedQuote)>();

        foreach (var rawCitation in modelReply.Citations)
        {
            if (!Guid.TryParse(rawCitation.ChunkId, out var chunkId))
            {
                return new GroundedChatResult("not found", true, []);
            }

            if (!chunkLookup.TryGetValue(chunkId, out var chunk))
            {
                return new GroundedChatResult("not found", true, []);
            }

            var normalizedQuote = NormalizeWhitespace(rawCitation.Quote);
            if (string.IsNullOrWhiteSpace(normalizedQuote))
            {
                return new GroundedChatResult("not found", true, []);
            }

            var normalizedChunk = NormalizeWhitespace(chunk.Content);
            if (!normalizedChunk.Contains(normalizedQuote, StringComparison.Ordinal))
            {
                return new GroundedChatResult("not found", true, []);
            }

            if (seen.Add((chunk.ChunkId, normalizedQuote)))
            {
                verifiedCitations.Add(new VerifiedCitation(
                    chunk.DocumentId,
                    chunk.DocumentVersionId,
                    chunk.ChunkId,
                    chunk.DocumentTitle,
                    chunk.VersionNumber,
                    chunk.PageNumber,
                    rawCitation.Quote.Trim()));
            }
        }

        if (verifiedCitations.Count == 0)
        {
            return new GroundedChatResult("not found", true, []);
        }

        return new GroundedChatResult(modelReply.Answer.Trim(), false, verifiedCitations);
    }

    private static string NormalizeWhitespace(string? value)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            return string.Empty;
        }

        return string.Join(' ', value.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));
    }

    private static double ComputeCosineDistance(float[] a, float[] b)
    {
        if (a.Length == 0 || b.Length == 0 || a.Length != b.Length)
        {
            return 2.0;
        }

        double dot = 0;
        double normA = 0;
        double normB = 0;
        for (var i = 0; i < a.Length; i++)
        {
            dot += a[i] * b[i];
            normA += a[i] * a[i];
            normB += b[i] * b[i];
        }

        var denom = Math.Sqrt(normA) * Math.Sqrt(normB);
        if (denom == 0)
        {
            return 2.0;
        }

        var similarity = Math.Clamp(dot / denom, -1.0, 1.0);
        return 1.0 - similarity;
    }

    private sealed class SqliteChunkRow
    {
        public Guid ChunkId { get; set; }
        public Guid DocumentId { get; set; }
        public string DocumentTitle { get; set; } = string.Empty;
        public Guid DocumentVersionId { get; set; }
        public int VersionNumber { get; set; }
        public int ChunkIndex { get; set; }
        public int? PageNumber { get; set; }
        public string Content { get; set; } = string.Empty;
        public string EmbeddingJson { get; set; } = "[]";
    }
}
