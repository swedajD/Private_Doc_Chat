CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS users (
    id uuid PRIMARY KEY,
    email varchar(320) NOT NULL UNIQUE,
    password_hash text NOT NULL,
    created_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS chats (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL,
    title varchar(200) NOT NULL,
    created_at timestamptz NOT NULL,
    updated_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_chats_user_id ON chats (user_id);

CREATE TABLE IF NOT EXISTS documents (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL,
    chat_id uuid NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
    title varchar(300) NOT NULL,
    current_version_id uuid NULL,
    created_at timestamptz NOT NULL,
    updated_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_documents_user_id ON documents (user_id);
CREATE INDEX IF NOT EXISTS ix_documents_user_chat ON documents (user_id, chat_id);

CREATE TABLE IF NOT EXISTS document_versions (
    id uuid PRIMARY KEY,
    document_id uuid NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    user_id uuid NOT NULL,
    chat_id uuid NOT NULL,
    version_number integer NOT NULL,
    file_name varchar(300) NOT NULL,
    content_type varchar(150) NOT NULL,
    storage_path text NOT NULL,
    sha256 varchar(64) NOT NULL,
    is_current boolean NOT NULL,
    created_at timestamptz NOT NULL,
    UNIQUE (document_id, version_number)
);
CREATE UNIQUE INDEX IF NOT EXISTS ix_document_versions_current ON document_versions (document_id) WHERE is_current = true;
CREATE INDEX IF NOT EXISTS ix_document_versions_user_id ON document_versions (user_id);
CREATE INDEX IF NOT EXISTS ix_document_versions_user_chat ON document_versions (user_id, chat_id);

CREATE TABLE IF NOT EXISTS document_chunks (
    id uuid PRIMARY KEY,
    document_id uuid NOT NULL,
    document_version_id uuid NOT NULL REFERENCES document_versions(id) ON DELETE CASCADE,
    user_id uuid NOT NULL,
    chat_id uuid NOT NULL,
    chunk_index integer NOT NULL,
    page_number integer NULL,
    content text NOT NULL,
    embedding vector(768) NULL,
    created_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_document_chunks_user_chat_version ON document_chunks (user_id, chat_id, document_version_id);

CREATE TABLE IF NOT EXISTS chat_messages (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL,
    chat_id uuid NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
    role varchar(32) NOT NULL,
    content text NOT NULL,
    is_not_found boolean NOT NULL,
    created_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_chat_messages_user_id ON chat_messages (user_id);
CREATE INDEX IF NOT EXISTS ix_chat_messages_user_chat ON chat_messages (user_id, chat_id);

CREATE TABLE IF NOT EXISTS message_citations (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL,
    chat_id uuid NOT NULL,
    chat_message_id uuid NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
    document_id uuid NOT NULL,
    document_version_id uuid NOT NULL,
    chunk_id uuid NOT NULL,
    document_title varchar(300) NOT NULL,
    version_number integer NOT NULL,
    page_number integer NULL,
    quote text NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_message_citations_user_id ON message_citations (user_id);
CREATE INDEX IF NOT EXISTS ix_message_citations_user_chat ON message_citations (user_id, chat_id);
CREATE INDEX IF NOT EXISTS ix_message_citations_document_id ON message_citations (document_id);
