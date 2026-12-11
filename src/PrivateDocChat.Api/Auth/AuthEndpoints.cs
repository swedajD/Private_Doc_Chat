using System.Security.Claims;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using PrivateDocChat.Api.Data;

namespace PrivateDocChat.Api.Auth;

public sealed record AuthRequest(string Email, string Password);
public sealed record UserDto(Guid Id, string Email);

public static class AuthEndpoints
{
    public static IEndpointRouteBuilder MapAuthEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/auth");

        group.MapPost("/register", async (
            AuthRequest request,
            AppDbContext db,
            IPasswordHasher<User> hasher,
            HttpContext httpContext,
            CancellationToken ct) =>
        {
            var email = (request.Email ?? string.Empty).Trim().ToLowerInvariant();
            if (string.IsNullOrWhiteSpace(email) || !email.Contains('@'))
            {
                return Results.BadRequest(new { error = "A valid email address is required." });
            }

            if (string.IsNullOrEmpty(request.Password) || request.Password.Length < 8)
            {
                return Results.BadRequest(new { error = "Password must be at least 8 characters." });
            }

            var exists = await db.Users.AnyAsync(u => u.Email == email, ct);
            if (exists)
            {
                return Results.Conflict(new { error = "An account with this email already exists." });
            }

            var user = new User
            {
                Id = Guid.NewGuid(),
                Email = email,
                CreatedAt = DateTimeOffset.UtcNow
            };
            user.PasswordHash = hasher.HashPassword(user, request.Password);

            db.Users.Add(user);
            await db.SaveChangesAsync(ct);

            await SignInCookieAsync(httpContext, user);
            return Results.Created("/api/auth/me", new UserDto(user.Id, user.Email));
        });

        group.MapPost("/login", async (
            AuthRequest request,
            AppDbContext db,
            IPasswordHasher<User> hasher,
            HttpContext httpContext,
            CancellationToken ct) =>
        {
            var email = (request.Email ?? string.Empty).Trim().ToLowerInvariant();
            if (string.IsNullOrWhiteSpace(email) || string.IsNullOrEmpty(request.Password))
            {
                return Results.BadRequest(new { error = "Email and password are required." });
            }

            var user = await db.Users.FirstOrDefaultAsync(u => u.Email == email, ct);
            if (user is null)
            {
                return Results.Json(new { error = "Invalid email or password." }, statusCode: StatusCodes.Status401Unauthorized);
            }

            var verification = hasher.VerifyHashedPassword(user, user.PasswordHash, request.Password);
            if (verification == PasswordVerificationResult.Failed)
            {
                return Results.Json(new { error = "Invalid email or password." }, statusCode: StatusCodes.Status401Unauthorized);
            }

            await SignInCookieAsync(httpContext, user);
            return Results.Ok(new UserDto(user.Id, user.Email));
        });

        group.MapPost("/logout", async (HttpContext httpContext) =>
        {
            await httpContext.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
            return Results.NoContent();
        });

        group.MapGet("/me", async (
            ICurrentUserAccessor currentUser,
            AppDbContext db,
            CancellationToken ct) =>
        {
            var userId = currentUser.GetRequiredUserId();
            var user = await db.Users
                .AsNoTracking()
                .Where(u => u.Id == userId)
                .Select(u => new UserDto(u.Id, u.Email))
                .FirstOrDefaultAsync(ct);

            return user is null ? Results.Unauthorized() : Results.Ok(user);
        }).RequireAuthorization();

        return app;
    }

    private static Task SignInCookieAsync(HttpContext httpContext, User user)
    {
        var claims = new List<Claim>
        {
            new(ClaimTypes.NameIdentifier, user.Id.ToString()),
            new(ClaimTypes.Email, user.Email)
        };
        var identity = new ClaimsIdentity(claims, CookieAuthenticationDefaults.AuthenticationScheme);
        var principal = new ClaimsPrincipal(identity);
        return httpContext.SignInAsync(
            CookieAuthenticationDefaults.AuthenticationScheme,
            principal,
            new AuthenticationProperties { IsPersistent = true });
    }
}
