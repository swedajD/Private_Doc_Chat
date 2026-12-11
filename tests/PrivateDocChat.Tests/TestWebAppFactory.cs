using System.Collections.Concurrent;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Logging;
using PrivateDocChat.Api.Data;
using PrivateDocChat.Api.Gemini;

namespace PrivateDocChat.Tests;

public sealed class CapturingLoggerProvider : ILoggerProvider
{
    public ConcurrentQueue<string> Messages { get; } = new();

    public ILogger CreateLogger(string categoryName) => new CapturingLogger(categoryName, Messages);

    public void Dispose() { }

    private sealed class CapturingLogger(string category, ConcurrentQueue<string> messages) : ILogger
    {
        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;
        public bool IsEnabled(LogLevel logLevel) => true;
        public void Log<TState>(
            LogLevel logLevel,
            EventId eventId,
            TState state,
            Exception? exception,
            Func<TState, Exception?, string> formatter)
        {
            var text = $"[{logLevel}] {category}: {formatter(state, exception)}";
            if (exception is not null)
            {
                text += $" | {exception.Message}";
            }
            messages.Enqueue(text);
        }
    }
}

public sealed class FakeGeminiClient : IGeminiClient
{
    public Func<string, IReadOnlyList<RetrievedChunkForPrompt>, GeminiAnswerDto>? CustomAnswerHandler { get; set; }
    public Func<string, float[]>? CustomEmbedHandler { get; set; }

    public Task<float[]> EmbedAsync(string text, string taskType, CancellationToken ct)
    {
        if (CustomEmbedHandler is not null)
        {
            return Task.FromResult(CustomEmbedHandler(text));
        }

        // Deterministic 768-dim unit vector seeded by simple keyword/trigram features so matching terms have low cosine distance.
        var vec = new float[768];
        var tokens = text.ToLowerInvariant().Split([' ', '\n', '\r', '.', ',', '?', '!', ':', ';'], StringSplitOptions.RemoveEmptyEntries);
        foreach (var token in tokens)
        {
            var hash = System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(token));
            var idx = (int)(BitConverter.ToUInt32(hash, 0) % 768);
            vec[idx] += 1f;
        }

        var norm = MathF.Sqrt(vec.Sum(x => x * x));
        if (norm == 0f)
        {
            vec[0] = 1f;
        }
        else
        {
            for (var i = 0; i < vec.Length; i++)
            {
                vec[i] /= norm;
            }
        }

        return Task.FromResult(vec);
    }

    public async Task<IReadOnlyList<float[]>> EmbedBatchAsync(
        IReadOnlyList<string> texts,
        string taskType,
        CancellationToken ct)
    {
        var results = new List<float[]>(texts.Count);
        foreach (var text in texts)
        {
            results.Add(await EmbedAsync(text, taskType, ct));
        }
        return results;
    }

    public Task<GeminiAnswerDto> GenerateGroundedAnswerAsync(
        string question,
        IReadOnlyList<RetrievedChunkForPrompt> chunks,
        CancellationToken ct)
    {
        if (CustomAnswerHandler is not null)
        {
            return Task.FromResult(CustomAnswerHandler(question, chunks));
        }

        var first = chunks.FirstOrDefault();
        if (first is null)
        {
            return Task.FromResult(new GeminiAnswerDto("not_found", "not found", []));
        }

        var quote = first.Content.Length > 120 ? first.Content[..120] : first.Content;
        return Task.FromResult(new GeminiAnswerDto(
            "answered",
            $"Based on {first.DocumentTitle} (v{first.VersionNumber}): {quote}",
            [new GeminiCitationDto(first.ChunkId.ToString(), quote)]));
    }
}

public sealed class TestWebAppFactory : WebApplicationFactory<Program>
{
    private readonly SqliteConnection _connection;
    public string UploadsRoot { get; } = Path.Combine(Path.GetTempPath(), "pdc-tests", Guid.NewGuid().ToString("N"));
    public FakeGeminiClient FakeGemini { get; } = new();
    public CapturingLoggerProvider LoggerProvider { get; } = new();

    public TestWebAppFactory()
    {
        Directory.CreateDirectory(UploadsRoot);
        _connection = new SqliteConnection("DataSource=:memory:");
        _connection.Open();
    }

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Development");
        builder.UseContentRoot(FindApiRoot());

        builder.ConfigureAppConfiguration((_, config) =>
        {
            config.AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["Storage:UploadsRoot"] = UploadsRoot,
                ["Database:AutoCreateSchema"] = "true",
                ["ConnectionStrings:Default"] = string.Empty,
                ["Gemini:ApiKey"] = "test-only-placeholder-key"
            });
        });

        builder.ConfigureLogging(logging => logging.AddProvider(LoggerProvider));

        builder.ConfigureServices(services =>
        {
            services.RemoveAll<DbContextOptions<AppDbContext>>();
            // EF Core 9+ also stores the app's UseXxx(...) call here
            services.RemoveAll<Microsoft.EntityFrameworkCore.Infrastructure.IDbContextOptionsConfiguration<AppDbContext>>();
            services.AddDbContext<AppDbContext>(options =>
            {
                options.UseSqlite(_connection);
                options.EnableSensitiveDataLogging(false);
            });

            services.RemoveAll<IGeminiClient>();
            services.AddSingleton<IGeminiClient>(FakeGemini);
        });
    }

    private static string FindApiRoot()
    {
        for (var dir = new DirectoryInfo(AppContext.BaseDirectory); dir is not null; dir = dir.Parent)
        {
            var candidate = Path.Combine(dir.FullName, "src", "PrivateDocChat.Api");
            if (Directory.Exists(candidate))
                return candidate;
        }

        throw new DirectoryNotFoundException("Could not locate src/PrivateDocChat.Api.");
    }

    protected override void Dispose(bool disposing)
    {
        base.Dispose(disposing);
        if (disposing)
        {
            _connection.Dispose();
            if (Directory.Exists(UploadsRoot))
            {
                Directory.Delete(UploadsRoot, recursive: true);
            }
        }
    }
}
