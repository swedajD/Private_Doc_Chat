using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using PrivateDocChat.Api.Auth;
using PrivateDocChat.Api.Chat;
using PrivateDocChat.Api.Data;
using PrivateDocChat.Api.Documents;
using PrivateDocChat.Api.Gemini;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddHttpContextAccessor();
builder.Services.AddScoped<ICurrentUserAccessor, HttpCurrentUserAccessor>();
builder.Services.AddScoped<IPasswordHasher<User>, PasswordHasher<User>>();
builder.Services.AddSingleton<DocumentFileStore>();
builder.Services.AddScoped<RagService>();

builder.Services.Configure<GeminiOptions>(options =>
{
    builder.Configuration.GetSection("Gemini").Bind(options);
    if (string.IsNullOrWhiteSpace(options.ApiKey))
    {
        options.ApiKey = Environment.GetEnvironmentVariable("GEMINI_API_KEY") ?? string.Empty;
    }
});
builder.Services.AddHttpClient<IGeminiClient, GeminiRestClient>();

var rawConnectionString = builder.Configuration.GetConnectionString("Default");
if (string.IsNullOrWhiteSpace(rawConnectionString))
{
    rawConnectionString = Environment.GetEnvironmentVariable("DATABASE_URL");
}
var connectionString = NormalizePostgresConnectionString(rawConnectionString);
builder.Services.AddDbContext<AppDbContext>(options =>
{
    if (!string.IsNullOrWhiteSpace(connectionString))
    {
        options.UseNpgsql(connectionString, npgsql => npgsql.UseVector());
    }
    options.EnableSensitiveDataLogging(false);
});

builder.Services.Configure<ForwardedHeadersOptions>(options =>
{
    options.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
    options.KnownIPNetworks.Clear();
    options.KnownProxies.Clear();
});

builder.Services
    .AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme)
    .AddCookie(options =>
    {
        options.Cookie.Name = "pdc_auth";
        options.Cookie.HttpOnly = true;
        options.Cookie.SameSite = SameSiteMode.Lax;
        options.Cookie.SecurePolicy = builder.Environment.IsDevelopment()
            ? CookieSecurePolicy.SameAsRequest
            : CookieSecurePolicy.Always;
        options.ExpireTimeSpan = TimeSpan.FromDays(7);
        options.SlidingExpiration = true;
        options.Events.OnRedirectToLogin = ctx =>
        {
            ctx.Response.StatusCode = StatusCodes.Status401Unauthorized;
            return Task.CompletedTask;
        };
        options.Events.OnRedirectToAccessDenied = ctx =>
        {
            ctx.Response.StatusCode = StatusCodes.Status403Forbidden;
            return Task.CompletedTask;
        };
    });

builder.Services.AddAuthorization();

var app = builder.Build();

app.UseForwardedHeaders();

using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    if (db.Database.IsNpgsql())
    {
        await db.Database.ExecuteSqlRawAsync("CREATE EXTENSION IF NOT EXISTS vector;");
        await db.Database.EnsureCreatedAsync();
        await UpgradeLegacyPostgresSchemaForChatsAsync(db);
    }
    else if (app.Configuration.GetValue<bool>("Database:AutoCreateSchema"))
    {
        await db.Database.EnsureCreatedAsync();
    }
}

app.UseDefaultFiles();
app.UseStaticFiles();

app.UseAuthentication();
app.UseAuthorization();

app.MapGet("/api/health", async (AppDbContext db, CancellationToken ct) =>
{
    try
    {
        if (!await db.Database.CanConnectAsync(ct))
        {
            return Results.Json(
                new { status = "unhealthy", database = "unreachable" },
                statusCode: StatusCodes.Status503ServiceUnavailable);
        }

        await db.Database.ExecuteSqlRawAsync("SELECT 1", ct);
        return Results.Ok(new { status = "ok", database = "ok" });
    }
    catch
    {
        return Results.Json(
            new { status = "unhealthy", database = "error" },
            statusCode: StatusCodes.Status503ServiceUnavailable);
    }
});
app.MapAuthEndpoints();
app.MapDocumentEndpoints();
app.MapChatEndpoints();

var webRoot = app.Environment.WebRootPath
    ?? Path.Combine(app.Environment.ContentRootPath, "wwwroot");
if (File.Exists(Path.Combine(webRoot, "index.html")))
{
    app.MapFallbackToFile("index.html");
}

app.Run();

static async Task UpgradeLegacyPostgresSchemaForChatsAsync(AppDbContext db)
{
    // Idempotent upgrade for databases created before multi-chat support.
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

        CREATE INDEX IF NOT EXISTS ix_documents_user_chat ON documents (user_id, chat_id);
        CREATE INDEX IF NOT EXISTS ix_document_versions_user_chat ON document_versions (user_id, chat_id);
        CREATE INDEX IF NOT EXISTS ix_document_chunks_user_chat_version ON document_chunks (user_id, chat_id, document_version_id);
        CREATE INDEX IF NOT EXISTS ix_chat_messages_user_chat ON chat_messages (user_id, chat_id);
        CREATE INDEX IF NOT EXISTS ix_message_citations_user_chat ON message_citations (user_id, chat_id);
        """;

    await db.Database.ExecuteSqlRawAsync(sql);
}

static string? NormalizePostgresConnectionString(string? raw)
{
    if (string.IsNullOrWhiteSpace(raw))
    {
        return raw;
    }

    if (!raw.StartsWith("postgres://", StringComparison.OrdinalIgnoreCase) &&
        !raw.StartsWith("postgresql://", StringComparison.OrdinalIgnoreCase))
    {
        return raw;
    }

    var uri = new Uri(raw);
    var userInfo = uri.UserInfo.Split(':', 2);
    var csb = new NpgsqlConnectionStringBuilder
    {
        Host = uri.Host,
        Port = uri.Port > 0 ? uri.Port : 5432,
        Database = uri.AbsolutePath.TrimStart('/'),
        Username = userInfo.Length > 0 ? Uri.UnescapeDataString(userInfo[0]) : string.Empty,
        Password = userInfo.Length > 1 ? Uri.UnescapeDataString(userInfo[1]) : string.Empty
    };

    var query = System.Web.HttpUtility.ParseQueryString(uri.Query);
    var sslMode = query["sslmode"];
    if (!string.IsNullOrWhiteSpace(sslMode) && Enum.TryParse<SslMode>(sslMode, true, out var parsedSsl))
    {
        csb.SslMode = parsedSsl;
    }

    return csb.ConnectionString;
}

public partial class Program;
