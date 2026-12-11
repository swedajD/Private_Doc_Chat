using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;
using Pgvector;
using PrivateDocChat.Api.Auth;

namespace PrivateDocChat.Api.Data;

/// <summary>
/// Application EF Core DbContext enforcing per-user global query filters on all user-owned tables.
/// </summary>
public sealed class AppDbContext(
    DbContextOptions<AppDbContext> options,
    ICurrentUserAccessor currentUser) : DbContext(options)
{
    private readonly ICurrentUserAccessor _currentUser = currentUser;

    public DbSet<User> Users => Set<User>();
    public DbSet<Chat> Chats => Set<Chat>();
    public DbSet<Document> Documents => Set<Document>();
    public DbSet<DocumentVersion> DocumentVersions => Set<DocumentVersion>();
    public DbSet<DocumentChunk> DocumentChunks => Set<DocumentChunk>();
    public DbSet<ChatMessage> ChatMessages => Set<ChatMessage>();
    public DbSet<MessageCitation> MessageCitations => Set<MessageCitation>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        var isNpgsql = Database.IsNpgsql();
        if (isNpgsql)
        {
            modelBuilder.HasPostgresExtension("vector");
        }

        modelBuilder.Entity<User>(e =>
        {
            e.ToTable("users");
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).HasColumnName("id");
            e.Property(x => x.Email).HasColumnName("email").IsRequired().HasMaxLength(320);
            e.Property(x => x.PasswordHash).HasColumnName("password_hash").IsRequired();
            e.Property(x => x.CreatedAt).HasColumnName("created_at");
            e.HasIndex(x => x.Email).IsUnique();
        });

        modelBuilder.Entity<Chat>(e =>
        {
            e.ToTable("chats");
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).HasColumnName("id");
            e.Property(x => x.UserId).HasColumnName("user_id");
            e.Property(x => x.Title).HasColumnName("title").IsRequired().HasMaxLength(200);
            e.Property(x => x.CreatedAt).HasColumnName("created_at");
            e.Property(x => x.UpdatedAt).HasColumnName("updated_at");
            e.HasIndex(x => x.UserId);
            e.HasQueryFilter(x => _currentUser.UserId != null && x.UserId == _currentUser.UserId);
        });

        modelBuilder.Entity<Document>(e =>
        {
            e.ToTable("documents");
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).HasColumnName("id");
            e.Property(x => x.UserId).HasColumnName("user_id");
            e.Property(x => x.ChatId).HasColumnName("chat_id");
            e.Property(x => x.Title).HasColumnName("title").IsRequired().HasMaxLength(300);
            e.Property(x => x.CurrentVersionId).HasColumnName("current_version_id");
            e.Property(x => x.CreatedAt).HasColumnName("created_at");
            e.Property(x => x.UpdatedAt).HasColumnName("updated_at");
            e.HasIndex(x => x.UserId);
            e.HasIndex(x => new { x.UserId, x.ChatId });
            e.HasOne(x => x.Chat)
                .WithMany(c => c.Documents)
                .HasForeignKey(x => x.ChatId)
                .OnDelete(DeleteBehavior.Cascade);
            e.HasQueryFilter(x => _currentUser.UserId != null && x.UserId == _currentUser.UserId);
        });

        modelBuilder.Entity<DocumentVersion>(e =>
        {
            e.ToTable("document_versions");
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).HasColumnName("id");
            e.Property(x => x.DocumentId).HasColumnName("document_id");
            e.Property(x => x.UserId).HasColumnName("user_id");
            e.Property(x => x.ChatId).HasColumnName("chat_id");
            e.Property(x => x.VersionNumber).HasColumnName("version_number");
            e.Property(x => x.FileName).HasColumnName("file_name").IsRequired().HasMaxLength(300);
            e.Property(x => x.ContentType).HasColumnName("content_type").IsRequired().HasMaxLength(150);
            e.Property(x => x.StoragePath).HasColumnName("storage_path").IsRequired();
            e.Property(x => x.Sha256).HasColumnName("sha256").IsRequired().HasMaxLength(64);
            e.Property(x => x.IsCurrent).HasColumnName("is_current");
            e.Property(x => x.CreatedAt).HasColumnName("created_at");
            e.HasIndex(x => new { x.DocumentId, x.VersionNumber }).IsUnique();
            e.HasIndex(x => x.DocumentId)
                .IsUnique()
                .HasFilter(isNpgsql ? "is_current = true" : "is_current = 1");
            e.HasIndex(x => x.UserId);
            e.HasIndex(x => new { x.UserId, x.ChatId });
            e.HasOne(x => x.Document)
                .WithMany(d => d.Versions)
                .HasForeignKey(x => x.DocumentId)
                .OnDelete(DeleteBehavior.Cascade);
            e.HasQueryFilter(x => _currentUser.UserId != null && x.UserId == _currentUser.UserId);
        });

        modelBuilder.Entity<DocumentChunk>(e =>
        {
            e.ToTable("document_chunks");
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).HasColumnName("id");
            e.Property(x => x.DocumentId).HasColumnName("document_id");
            e.Property(x => x.DocumentVersionId).HasColumnName("document_version_id");
            e.Property(x => x.UserId).HasColumnName("user_id");
            e.Property(x => x.ChatId).HasColumnName("chat_id");
            e.Property(x => x.ChunkIndex).HasColumnName("chunk_index");
            e.Property(x => x.PageNumber).HasColumnName("page_number");
            e.Property(x => x.Content).HasColumnName("content").IsRequired();
            e.Property(x => x.CreatedAt).HasColumnName("created_at");

            if (isNpgsql)
            {
                e.Property(x => x.Embedding).HasColumnName("embedding").HasColumnType("vector(768)");
            }
            else
            {
                e.Property(x => x.Embedding)
                    .HasColumnName("embedding")
                    .HasConversion(
                        v => v == null ? null : JsonSerializer.Serialize(v.ToArray(), (JsonSerializerOptions?)null),
                        s => s == null ? null : new Vector(JsonSerializer.Deserialize<float[]>(s, (JsonSerializerOptions?)null)!));
            }

            e.HasIndex(x => x.UserId);
            e.HasIndex(x => new { x.UserId, x.ChatId, x.DocumentVersionId });
            e.HasOne(x => x.DocumentVersion)
                .WithMany(v => v.Chunks)
                .HasForeignKey(x => x.DocumentVersionId)
                .OnDelete(DeleteBehavior.Cascade);
            e.HasQueryFilter(x => _currentUser.UserId != null && x.UserId == _currentUser.UserId);
        });

        modelBuilder.Entity<ChatMessage>(e =>
        {
            e.ToTable("chat_messages");
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).HasColumnName("id");
            e.Property(x => x.UserId).HasColumnName("user_id");
            e.Property(x => x.ChatId).HasColumnName("chat_id");
            e.Property(x => x.Role).HasColumnName("role").IsRequired().HasMaxLength(32);
            e.Property(x => x.Content).HasColumnName("content").IsRequired();
            e.Property(x => x.IsNotFound).HasColumnName("is_not_found");
            e.Property(x => x.CreatedAt).HasColumnName("created_at");
            e.HasIndex(x => x.UserId);
            e.HasIndex(x => new { x.UserId, x.ChatId });
            e.HasOne(x => x.Chat)
                .WithMany(c => c.Messages)
                .HasForeignKey(x => x.ChatId)
                .OnDelete(DeleteBehavior.Cascade);
            e.HasQueryFilter(x => _currentUser.UserId != null && x.UserId == _currentUser.UserId);
        });

        modelBuilder.Entity<MessageCitation>(e =>
        {
            e.ToTable("message_citations");
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).HasColumnName("id");
            e.Property(x => x.UserId).HasColumnName("user_id");
            e.Property(x => x.ChatId).HasColumnName("chat_id");
            e.Property(x => x.ChatMessageId).HasColumnName("chat_message_id");
            e.Property(x => x.DocumentId).HasColumnName("document_id");
            e.Property(x => x.DocumentVersionId).HasColumnName("document_version_id");
            e.Property(x => x.ChunkId).HasColumnName("chunk_id");
            e.Property(x => x.DocumentTitle).HasColumnName("document_title").IsRequired().HasMaxLength(300);
            e.Property(x => x.VersionNumber).HasColumnName("version_number");
            e.Property(x => x.PageNumber).HasColumnName("page_number");
            e.Property(x => x.Quote).HasColumnName("quote").IsRequired();
            e.HasIndex(x => x.UserId);
            e.HasIndex(x => new { x.UserId, x.ChatId });
            e.HasIndex(x => x.DocumentId);
            e.HasOne(x => x.ChatMessage)
                .WithMany(m => m.Citations)
                .HasForeignKey(x => x.ChatMessageId)
                .OnDelete(DeleteBehavior.Cascade);
            e.HasQueryFilter(x => _currentUser.UserId != null && x.UserId == _currentUser.UserId);
        });

        if (!isNpgsql)
        {
            var dtoConverter = new ValueConverter<DateTimeOffset, string>(
                v => v.ToUniversalTime().ToString("O"),
                s => DateTimeOffset.Parse(s));

            foreach (var entityType in modelBuilder.Model.GetEntityTypes())
            {
                foreach (var property in entityType.GetProperties())
                {
                    if (property.ClrType == typeof(DateTimeOffset))
                    {
                        property.SetValueConverter(dtoConverter);
                    }
                }
            }
        }
    }
}
