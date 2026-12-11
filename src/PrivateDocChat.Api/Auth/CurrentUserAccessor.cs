using System.Security.Claims;

namespace PrivateDocChat.Api.Auth;

/// <summary>
/// Resolves the signed-in user ID strictly from the authenticated cookie principal.
/// </summary>
public interface ICurrentUserAccessor
{
    Guid? UserId { get; }
    Guid GetRequiredUserId();
}

public sealed class HttpCurrentUserAccessor(IHttpContextAccessor httpContextAccessor) : ICurrentUserAccessor
{
    public Guid? UserId
    {
        get
        {
            var principal = httpContextAccessor.HttpContext?.User;
            if (principal?.Identity?.IsAuthenticated != true)
            {
                return null;
            }

            var raw = principal.FindFirstValue(ClaimTypes.NameIdentifier);
            return Guid.TryParse(raw, out var id) ? id : null;
        }
    }

    public Guid GetRequiredUserId()
        => UserId ?? throw new UnauthorizedAccessException("Authenticated user cookie is required.");
}
