using System.Security.Cryptography;
using System.Text;
using UglyToad.PdfPig;

namespace PrivateDocChat.Api.Documents;

public static class DocumentProcessor
{
    private static readonly HashSet<string> AllowedExtensions = new(StringComparer.OrdinalIgnoreCase)
    {
        ".txt", ".md", ".pdf"
    };

    public const long MaxFileBytes = 10 * 1024 * 1024; // 10 MB

    public static bool IsAllowedExtension(string fileName)
    {
        var ext = Path.GetExtension(fileName);
        return !string.IsNullOrEmpty(ext) && AllowedExtensions.Contains(ext);
    }

    public static string ExtractText(byte[] bytes, string fileName)
    {
        var ext = Path.GetExtension(fileName);
        if (string.Equals(ext, ".pdf", StringComparison.OrdinalIgnoreCase))
        {
            using var stream = new MemoryStream(bytes, writable: false);
            using var pdf = PdfDocument.Open(stream);
            var sb = new StringBuilder();
            foreach (var page in pdf.GetPages())
            {
                var pageText = page.Text;
                if (!string.IsNullOrWhiteSpace(pageText))
                {
                    if (sb.Length > 0)
                    {
                        sb.AppendLine();
                    }
                    sb.Append(pageText);
                }
            }
            return NormalizeText(sb.ToString());
        }

        if (string.Equals(ext, ".txt", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(ext, ".md", StringComparison.OrdinalIgnoreCase))
        {
            return NormalizeText(Encoding.UTF8.GetString(bytes));
        }

        throw new InvalidOperationException("Unsupported file extension. Only .txt, .md, and .pdf files are supported.");
    }

    public static List<string> ChunkText(string text, int maxChunkChars = 900, int overlapChars = 150)
    {
        var normalized = NormalizeText(text);
        if (string.IsNullOrWhiteSpace(normalized))
        {
            return [];
        }

        var chunks = new List<string>();
        var start = 0;

        while (start < normalized.Length)
        {
            var remaining = normalized.Length - start;
            if (remaining <= maxChunkChars)
            {
                var tail = normalized[start..].Trim();
                if (!string.IsNullOrEmpty(tail))
                {
                    chunks.Add(tail);
                }
                break;
            }

            var maxEnd = start + maxChunkChars;
            var splitAt = FindNaturalBreak(normalized, start, maxEnd);
            if (splitAt <= start)
            {
                splitAt = maxEnd;
            }

            var piece = normalized[start..splitAt].Trim();
            if (!string.IsNullOrEmpty(piece))
            {
                chunks.Add(piece);
            }

            var nextStart = Math.Max(start + 1, splitAt - overlapChars);
            if (nextStart < splitAt)
            {
                while (nextStart < splitAt && !char.IsWhiteSpace(normalized[nextStart - 1]))
                {
                    nextStart++;
                }
            }
            start = nextStart;
        }

        return chunks;
    }

    public static string ComputeSha256Hex(byte[] bytes)
        => Convert.ToHexStringLower(SHA256.HashData(bytes));

    private static string NormalizeText(string raw)
        => raw.Replace("\r\n", "\n").Replace('\r', '\n').Trim();

    private static int FindNaturalBreak(string text, int start, int maxEnd)
    {
        var minBreak = start + (maxEnd - start) / 2;
        var paragraphBreak = text.LastIndexOf("\n\n", maxEnd - 1, maxEnd - minBreak, StringComparison.Ordinal);
        if (paragraphBreak >= minBreak)
        {
            return paragraphBreak;
        }

        var lineBreak = text.LastIndexOf('\n', maxEnd - 1, maxEnd - minBreak);
        if (lineBreak >= minBreak)
        {
            return lineBreak;
        }

        var spaceBreak = text.LastIndexOf(' ', maxEnd - 1, maxEnd - minBreak);
        if (spaceBreak >= minBreak)
        {
            return spaceBreak;
        }

        return maxEnd;
    }
}

public sealed class DocumentFileStore(IConfiguration configuration, IWebHostEnvironment env)
{
    public string GetUploadsRoot()
    {
        var configured = configuration["Storage:UploadsRoot"];
        var root = string.IsNullOrWhiteSpace(configured) ? "uploads" : configured;
        return Path.IsPathRooted(root)
            ? root
            : Path.Combine(env.ContentRootPath, root);
    }

    public async Task<string> SaveAsync(
        Guid userId,
        Guid documentId,
        Guid versionId,
        string originalFileName,
        byte[] bytes,
        CancellationToken ct)
    {
        var ext = Path.GetExtension(originalFileName).ToLowerInvariant();
        var dir = Path.Combine(GetUploadsRoot(), userId.ToString("N"), documentId.ToString("N"));
        Directory.CreateDirectory(dir);

        var fullPath = Path.Combine(dir, $"{versionId:N}{ext}");
        await File.WriteAllBytesAsync(fullPath, bytes, ct);
        return fullPath;
    }

    public static void DeleteFiles(IEnumerable<string> storagePaths)
    {
        foreach (var path in storagePaths)
        {
            if (string.IsNullOrWhiteSpace(path))
            {
                continue;
            }

            if (File.Exists(path))
            {
                File.Delete(path);
            }

            var dir = Path.GetDirectoryName(path);
            if (!string.IsNullOrEmpty(dir) && Directory.Exists(dir) && !Directory.EnumerateFileSystemEntries(dir).Any())
            {
                Directory.Delete(dir);
            }
        }
    }
}
