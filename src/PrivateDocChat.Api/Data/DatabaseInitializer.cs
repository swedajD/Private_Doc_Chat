using Microsoft.EntityFrameworkCore;

namespace PrivateDocChat.Api.Data;

/// <summary>
/// Ensures PostgreSQL extensions, base tables, and idempotent schema upgrades are applied on startup.
/// </summary>
public static class DatabaseInitializer
{
    public static async Task InitializeAsync(AppDbContext db, IConfiguration configuration)
    {
        if (db.Database.IsNpgsql())
        {
            await db.Database.ExecuteSqlRawAsync("CREATE EXTENSION IF NOT EXISTS vector;");
            await db.Database.EnsureCreatedAsync();
            await ApplyPostgresUpgradesAsync(db);
        }
        else if (configuration.GetValue<bool>("Database:AutoCreateSchema"))
        {
            await db.Database.EnsureCreatedAsync();
        }
    }

    private static Task ApplyPostgresUpgradesAsync(AppDbContext db)
    {
        const string sql = """
            CREATE TABLE IF NOT EXISTS chats (
                id uuid PRIMARY KEY,
                user_id uuid NOT NULL,
                title varchar(200) NOT NULL,
                created_at timestamptz NOT NULL,
                updated_at timestamptz NOT NULL
            );
            CREATE INDEX IF NOT EXISTS ix_chats_user_id ON chats (user_id);

            ALTER TABLE documents ADD COLUMN IF NOT EXISTS chat_id uuid NULL;
            ALTER TABLE document_versions ADD COLUMN IF NOT EXISTS chat_id uuid NULL;
            ALTER TABLE document_chunks ADD COLUMN IF NOT EXISTS chat_id uuid NULL;
            ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS chat_id uuid NULL;
            ALTER TABLE message_citations ADD COLUMN IF NOT EXISTS chat_id uuid NULL;

            DO $$
            DECLARE
                r RECORD;
                default_chat_id uuid;
            BEGIN
                FOR r IN (
                    SELECT DISTINCT user_id FROM documents WHERE chat_id IS NULL
                    UNION
                    SELECT DISTINCT user_id FROM chat_messages WHERE chat_id IS NULL
                ) LOOP
                    SELECT id INTO default_chat_id FROM chats WHERE user_id = r.user_id ORDER BY created_at LIMIT 1;
                    IF default_chat_id IS NULL THEN
                        default_chat_id := gen_random_uuid();
                        INSERT INTO chats (id, user_id, title, created_at, updated_at)
                        VALUES (default_chat_id, r.user_id, 'General', NOW(), NOW());
                    END IF;

                    UPDATE documents SET chat_id = default_chat_id WHERE user_id = r.user_id AND chat_id IS NULL;
                    UPDATE document_versions SET chat_id = default_chat_id WHERE user_id = r.user_id AND chat_id IS NULL;
                    UPDATE document_chunks SET chat_id = default_chat_id WHERE user_id = r.user_id AND chat_id IS NULL;
                    UPDATE chat_messages SET chat_id = default_chat_id WHERE user_id = r.user_id AND chat_id IS NULL;
                    UPDATE message_citations SET chat_id = default_chat_id WHERE user_id = r.user_id AND chat_id IS NULL;
                END LOOP;
            END $$;

            ALTER TABLE documents ALTER COLUMN chat_id SET NOT NULL;
            ALTER TABLE document_versions ALTER COLUMN chat_id SET NOT NULL;
            ALTER TABLE document_chunks ALTER COLUMN chat_id SET NOT NULL;
            ALTER TABLE chat_messages ALTER COLUMN chat_id SET NOT NULL;
            ALTER TABLE message_citations ALTER COLUMN chat_id SET NOT NULL;

            ALTER TABLE document_chunks ADD COLUMN IF NOT EXISTS page_number integer NULL;
            ALTER TABLE message_citations ADD COLUMN IF NOT EXISTS page_number integer NULL;

            CREATE INDEX IF NOT EXISTS ix_documents_user_chat ON documents (user_id, chat_id);
            CREATE INDEX IF NOT EXISTS ix_document_versions_user_chat ON document_versions (user_id, chat_id);
            CREATE INDEX IF NOT EXISTS ix_document_chunks_user_chat_version ON document_chunks (user_id, chat_id, document_version_id);
            CREATE INDEX IF NOT EXISTS ix_chat_messages_user_chat ON chat_messages (user_id, chat_id);
            CREATE INDEX IF NOT EXISTS ix_message_citations_user_chat ON message_citations (user_id, chat_id);
            """;

        return db.Database.ExecuteSqlRawAsync(sql);
    }
}
