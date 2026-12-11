# AI Setup & Workflow Notes

## Ruleset & Main Prompts Used
The project was built against the invariants in [AGENTS.md](AGENTS.md), enforced via:
1. **Plan-first workflow**: Designed schema, REST contracts, and rule-by-rule verification criteria before writing code.
2. **Official documentation check**: Queried current `ai.google.dev` documentation for Gemini REST `:embedContent` (`gemini-embedding-2`, `outputDimensionality`, `taskType`) and `:generateContent` (`gemini-3.8-flash`, `systemInstruction`, `generationConfig.responseSchema`) before implementing [GeminiClient.cs](src/PrivateDocChat.Api/Gemini/GeminiClient.cs).
3. **Rule-per-test enforcement**: Every invariant (Rules 1–7) has a dedicated automated test in [RuleEnforcementTests.cs](tests/PrivateDocChat.Tests/RuleEnforcementTests.cs).

## Real Places Where AI / Tooling Was Wrong & How It Was Caught
1. **NuGet package version resolution (`net10.0` vs `11.0.x`)**:
   - *What happened*: Running `dotnet add package Npgsql.EntityFrameworkCore.PostgreSQL` and `Microsoft.AspNetCore.Mvc.Testing` without version pins initially resolved `11.0.x` packages targeting `net11.0`, failing restore against the `net10.0` SDK (`NU1202`).
   - *How it was caught*: Inspected the restore output and pinned `10.0.*` versions in the `.csproj` files so both API and test projects target `net10.0` cleanly.
2. **EF Core SQLite test compatibility (`DateTimeOffset` ordering & `Guid` text casing)**:
   - *What happened*: In the in-memory SQLite test harness, `OrderBy(m => m.CreatedAt)` on `DateTimeOffset` and case-sensitive `Guid` equality inside raw SQL (`c.user_id = @userId`) behave differently than native PostgreSQL `timestamptz` and `uuid`.
   - *How it was caught*: Added an explicit non-Npgsql `ValueConverter<DateTimeOffset, string>` (ISO-8601 UTC) in `AppDbContext.OnModelCreating` and `UPPER(...)` matching in the SQLite branch of `RagService.RetrieveTopChunksAsync`, while keeping native PostgreSQL `timestamptz`/`uuid` and `vector(768)` unchanged.
3. **xUnit adapter version & local environment constraints**:
   - *What happened*: `xunit.runner.visualstudio` initially pulled `4.0.2` alongside `xunit 2.9.3` (mismatched major adapter), and local Windows Smart App Control (`0x800711C7`) blocked running unsigned local binaries directly on Windows.
   - *How it was caught*: Inspected VSTest diagnostics (`/diag`) and `Get-AuthenticodeSignature`, pinned `xunit.runner.visualstudio` to `2.8.2`, verified WSL2 / Docker execution paths, and added `Dockerfile` + `docker-compose.yml` so reviewers can run the entire stack reproducibly.
