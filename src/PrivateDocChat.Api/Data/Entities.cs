using Pgvector;

namespace PrivateDocChat.Api.Data;

public sealed class User
{
    public Guid Id { get; set; }
    public string Email { get; set; } = string.Empty;
    public string PasswordHash { get; set; } = string.Empty;
    public DateTimeOffset CreatedAt { get; set; }
}

public sealed class Chat
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public string Title { get; set; } = string.Empty;
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }

    public List<Document> Documents { get; set; } = [];
    public List<ChatMessage> Messages { get; set; } = [];
}

public sealed class Document
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public Guid ChatId { get; set; }
    public string Title { get; set; } = string.Empty;
    public Guid? CurrentVersionId { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }

    public Chat Chat { get; set; } = null!;
    public List<DocumentVersion> Versions { get; set; } = [];
}

public sealed class DocumentVersion
{
    public Guid Id { get; set; }
    public Guid DocumentId { get; set; }
    public Guid UserId { get; set; }
    public Guid ChatId { get; set; }
    public int VersionNumber { get; set; }
    public string FileName { get; set; } = string.Empty;
    public string ContentType { get; set; } = string.Empty;
    public string StoragePath { get; set; } = string.Empty;
    public string Sha256 { get; set; } = string.Empty;
    public bool IsCurrent { get; set; }
    public DateTimeOffset CreatedAt { get; set; }

    public Document Document { get; set; } = null!;
    public List<DocumentChunk> Chunks { get; set; } = [];
}

public sealed class DocumentChunk
{
    public Guid Id { get; set; }
    public Guid DocumentId { get; set; }
    public Guid DocumentVersionId { get; set; }
    public Guid UserId { get; set; }
    public Guid ChatId { get; set; }
    public int ChunkIndex { get; set; }
    public int? PageNumber { get; set; }
    public string Content { get; set; } = string.Empty;
    public Vector? Embedding { get; set; }
    public DateTimeOffset CreatedAt { get; set; }

    public DocumentVersion DocumentVersion { get; set; } = null!;
}

public sealed class ChatMessage
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public Guid ChatId { get; set; }
    public string Role { get; set; } = string.Empty;
    public string Content { get; set; } = string.Empty;
    public bool IsNotFound { get; set; }
    public DateTimeOffset CreatedAt { get; set; }

    public Chat Chat { get; set; } = null!;
    public List<MessageCitation> Citations { get; set; } = [];
}

public sealed class MessageCitation
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public Guid ChatId { get; set; }
    public Guid ChatMessageId { get; set; }
    public Guid DocumentId { get; set; }
    public Guid DocumentVersionId { get; set; }
    public Guid ChunkId { get; set; }
    public string DocumentTitle { get; set; } = string.Empty;
    public int VersionNumber { get; set; }
    public int? PageNumber { get; set; }
    public string Quote { get; set; } = string.Empty;

    public ChatMessage ChatMessage { get; set; } = null!;
}
