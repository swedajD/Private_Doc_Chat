using System.Security.Cryptography;
using System.Text;
using UglyToad.PdfPig;
using UglyToad.PdfPig.Content;
using UglyToad.PdfPig.Exceptions;

namespace PrivateDocChat.Api.Documents;

public sealed record ExtractedPage(int? PageNumber, string Text);
public sealed record TextChunk(int? PageNumber, string Content);

public sealed class DocumentValidationException(string message) : Exception(message);

public static class DocumentProcessor
{
    private static readonly HashSet<string> AllowedExtensions = new(StringComparer.OrdinalIgnoreCase)
    {
        ".txt", ".md", ".pdf"
    };

    public const long MaxFileBytes = 10 * 1024 * 1024; // 10 MB
    public const int MaxPdfPages = 200;

    public static bool IsAllowedExtension(string fileName)
    {
        var ext = Path.GetExtension(fileName);
        return !string.IsNullOrEmpty(ext) && AllowedExtensions.Contains(ext);
    }

    public static List<ExtractedPage> ExtractPages(byte[] bytes, string fileName)
    {
        var ext = Path.GetExtension(fileName);
        if (string.Equals(ext, ".pdf", StringComparison.OrdinalIgnoreCase))
        {
            if (bytes.Length < 5 || Encoding.ASCII.GetString(bytes, 0, 5) != "%PDF-")
            {
                throw new DocumentValidationException("Invalid PDF file signature.");
            }

            try
            {
                using var stream = new MemoryStream(bytes, writable: false);
                using var pdf = PdfDocument.Open(stream);

                if (pdf.IsEncrypted)
                {
                    throw new DocumentValidationException("Encrypted or password-protected PDFs are not supported.");
                }

                if (pdf.NumberOfPages > MaxPdfPages)
                {
                    throw new DocumentValidationException($"PDF exceeds the {MaxPdfPages}-page limit.");
                }

                var pages = new List<ExtractedPage>();
                foreach (var page in pdf.GetPages())
                {
                    var layoutText = ExtractPageLayoutText(page);
                    if (!string.IsNullOrWhiteSpace(layoutText))
                    {
                        pages.Add(new ExtractedPage(page.Number, layoutText));
                    }
                }

                return pages;
            }
            catch (DocumentValidationException)
            {
                throw;
            }
            catch (PdfDocumentEncryptedException)
            {
                throw new DocumentValidationException("Encrypted or password-protected PDFs are not supported.");
            }
            catch (Exception)
            {
                throw new DocumentValidationException("Could not read PDF file. Ensure it is a valid, unencrypted PDF.");
            }
        }

        if (string.Equals(ext, ".txt", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(ext, ".md", StringComparison.OrdinalIgnoreCase))
        {
            var text = NormalizeText(Encoding.UTF8.GetString(bytes));
            return string.IsNullOrWhiteSpace(text) ? [] : [new ExtractedPage(null, text)];
        }

        throw new DocumentValidationException("Unsupported file extension. Only .txt, .md, and .pdf files are supported.");
    }

    /// <summary>
    /// Extracts words grouped into visual horizontal lines and separates wide column gaps with " | "
    /// so tabular PDF data preserves row-and-column structure.
    /// </summary>
    private static string ExtractPageLayoutText(Page page)
    {
        var words = page.GetWords().ToList();
        if (words.Count == 0)
        {
            return NormalizeText(page.Text);
        }

        // Sort top-to-bottom, then left-to-right.
        var sorted = words
            .OrderByDescending(w => w.BoundingBox.Bottom)
            .ThenBy(w => w.BoundingBox.Left)
            .ToList();

        var rows = new List<List<Word>>();
        const double rowTolerance = 3.5;

        foreach (var word in sorted)
        {
            var matchedRow = rows.LastOrDefault();
            if (matchedRow is not null &&
                Math.Abs(matchedRow[0].BoundingBox.Bottom - word.BoundingBox.Bottom) <= rowTolerance)
            {
                matchedRow.Add(word);
            }
            else
            {
                rows.Add([word]);
            }
        }

        var sb = new StringBuilder();
        foreach (var row in rows)
        {
            row.Sort((a, b) => a.BoundingBox.Left.CompareTo(b.BoundingBox.Left));
            if (sb.Length > 0)
            {
                sb.AppendLine();
            }

            for (var i = 0; i < row.Count; i++)
            {
                var current = row[i];
                if (i > 0)
                {
                    var prev = row[i - 1];
                    var gap = current.BoundingBox.Left - prev.BoundingBox.Right;
                    var avgCharWidth = prev.Text.Length > 0
                        ? Math.Max(2.0, prev.BoundingBox.Width / prev.Text.Length)
                        : 5.0;

                    // Wide horizontal gaps indicate distinct table columns.
                    sb.Append(gap > Math.Max(14.0, avgCharWidth * 2.8) ? " | " : " ");
                }
                sb.Append(current.Text);
            }
        }

        return NormalizeText(sb.ToString());
    }

    public static List<TextChunk> ChunkPages(
        IReadOnlyList<ExtractedPage> pages,
        int maxChunkChars = 900,
        int overlapChars = 150)
    {
        var result = new List<TextChunk>();

        foreach (var page in pages)
        {
            foreach (var chunkText in ChunkTextLineAware(page.Text, maxChunkChars, overlapChars))
            {
                result.Add(new TextChunk(page.PageNumber, chunkText));
            }
        }

        return result;
    }

    public static List<string> ChunkTextLineAware(string text, int maxChunkChars = 900, int overlapChars = 150)
    {
        var normalized = NormalizeText(text);
        if (string.IsNullOrWhiteSpace(normalized))
        {
            return [];
        }

        var lines = normalized.Split('\n');
        var chunks = new List<string>();
        var currentLines = new List<string>();
        var currentLen = 0;

        foreach (var rawLine in lines)
        {
            var line = rawLine.TrimEnd();
            if (line.Length > maxChunkChars)
            {
                if (currentLines.Count > 0)
                {
                    chunks.Add(string.Join('\n', currentLines).Trim());
                    currentLines.Clear();
                    currentLen = 0;
                }

                // Fallback split for unusually long single lines
                for (var i = 0; i < line.Length; i += maxChunkChars - overlapChars)
                {
                    var take = Math.Min(maxChunkChars, line.Length - i);
                    chunks.Add(line.Substring(i, take).Trim());
                    if (i + take >= line.Length) break;
                }
                continue;
            }

            var addedLen = (currentLines.Count > 0 ? 1 : 0) + line.Length;
            if (currentLen + addedLen > maxChunkChars && currentLines.Count > 0)
            {
                chunks.Add(string.Join('\n', currentLines).Trim());

                // Keep tail lines up to overlapChars so context/table headers carry smoothly without splitting rows.
                var overlapLines = new List<string>();
                var overlapLen = 0;
                for (var j = currentLines.Count - 1; j >= 0; j--)
                {
                    var l = currentLines[j];
                    if (overlapLen + l.Length + 1 > overlapChars)
                    {
                        break;
                    }
                    overlapLines.Insert(0, l);
                    overlapLen += l.Length + 1;
                }

                currentLines = overlapLines;
                currentLen = currentLines.Sum(l => l.Length) + Math.Max(0, currentLines.Count - 1);
            }

            currentLines.Add(line);
            currentLen += (currentLines.Count > 1 ? 1 : 0) + line.Length;
        }

        if (currentLines.Count > 0)
        {
            var tail = string.Join('\n', currentLines).Trim();
            if (!string.IsNullOrEmpty(tail))
            {
                chunks.Add(tail);
            }
        }

        return chunks;
    }

    public static string ComputeSha256Hex(byte[] bytes)
        => Convert.ToHexStringLower(SHA256.HashData(bytes));

    private static string NormalizeText(string raw)
        => raw.Replace("\r\n", "\n").Replace('\r', '\n').Trim();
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
