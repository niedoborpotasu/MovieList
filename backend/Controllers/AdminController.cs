using System.Security.Claims;
using backend.Data;
using backend.DTOs;
using backend.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace backend.Controllers;

[ApiController]
[Route("api/[controller]")]
[Authorize(Roles = "Admin")]
public class AdminController : ControllerBase
{
    private readonly AppDbContext _context;
    private readonly HashSet<string> _rootAdminEmails;

    public AdminController(AppDbContext context, IConfiguration configuration)
    {
        _context = context;
        _rootAdminEmails = (configuration.GetSection("Admin:Emails").Get<string[]>() ?? Array.Empty<string>())
            .Where(e => !string.IsNullOrWhiteSpace(e))
            .Select(e => e.Trim().ToLowerInvariant())
            .ToHashSet();
    }

    private bool IsRootAdminEmail(string? email)
    {
        return !string.IsNullOrWhiteSpace(email) && _rootAdminEmails.Contains(email.Trim().ToLowerInvariant());
    }

    private async Task<bool> IsCurrentUserRootAdminAsync(int currentUserId)
    {
        var currentEmail = await _context.Users
            .AsNoTracking()
            .Where(u => u.Id == currentUserId)
            .Select(u => u.Email)
            .FirstOrDefaultAsync();

        return IsRootAdminEmail(currentEmail);
    }

    private bool TryGetCurrentUserId(out int userId)
    {
        var userIdClaim = User.FindFirstValue(ClaimTypes.NameIdentifier);
        return int.TryParse(userIdClaim, out userId);
    }

    [HttpGet("stats")]
    public async Task<ActionResult<AdminStatsDto>> GetStats()
    {
        var uniqueMovies = await _context.UserMediaItems
            .Where(u => u.MediaItem != null && u.MediaItem.MediaType == MediaType.Movie)
            .Select(u => u.MediaItemId)
            .Distinct()
            .CountAsync();

        var uniqueSeries = await _context.UserMediaItems
            .Where(u => u.MediaItem != null && u.MediaItem.MediaType == MediaType.Series)
            .Select(u => u.MediaItemId)
            .Distinct()
            .CountAsync();

        var stats = new AdminStatsDto
        {
            TotalUsers = await _context.Users.CountAsync(),
            AdminUsers = await _context.Users.CountAsync(u => u.IsAdmin),
            DeactivatedUsers = await _context.Users.CountAsync(u => !u.IsActive),
            ActiveRankings = await _context.UserMediaItems.Select(u => u.UserId).Distinct().CountAsync(),
            TotalRankingEntries = await _context.UserMediaItems.CountAsync(),
            TotalMediaItems = uniqueMovies + uniqueSeries,
            UniqueMovies = uniqueMovies,
            UniqueSeries = uniqueSeries
        };

        return Ok(stats);
    }

    [HttpGet("users")]
    public async Task<ActionResult<IEnumerable<AdminUserDto>>> GetUsers([FromQuery] string? query)
    {
        IQueryable<User> usersQuery = _context.Users;

        if (!string.IsNullOrWhiteSpace(query))
        {
            var lowered = query.Trim().ToLower();
            usersQuery = usersQuery.Where(u =>
                u.Username.ToLower().Contains(lowered) ||
                u.Email.ToLower().Contains(lowered));
        }

        var users = await usersQuery
            .OrderByDescending(u => u.IsAdmin)
            .ThenByDescending(u => u.CreatedAt)
            .ToListAsync();

        var userIds = users.Select(u => u.Id).ToList();

        var rankingCounts = await _context.UserMediaItems
            .Where(r => userIds.Contains(r.UserId))
            .GroupBy(r => r.UserId)
            .Select(g => new { UserId = g.Key, Count = g.Count() })
            .ToDictionaryAsync(x => x.UserId, x => x.Count);

        var acceptedFriendships = await _context.Friendships
            .Where(f => f.Status == FriendshipStatus.Accepted &&
                        (userIds.Contains(f.RequesterId) || userIds.Contains(f.AddresseeId)))
            .Select(f => new { f.RequesterId, f.AddresseeId })
            .ToListAsync();

        var friendCounts = new Dictionary<int, int>();
        foreach (var f in acceptedFriendships)
        {
            friendCounts[f.RequesterId] = friendCounts.GetValueOrDefault(f.RequesterId) + 1;
            friendCounts[f.AddresseeId] = friendCounts.GetValueOrDefault(f.AddresseeId) + 1;
        }

        var result = users.Select(u => new AdminUserDto
        {
            Id = u.Id,
            Username = u.Username,
            Email = u.Email,
            IsAdmin = u.IsAdmin,
            IsRootAdmin = IsRootAdminEmail(u.Email),
            IsActive = u.IsActive,
            AvatarUrl = u.AvatarUrl,
            RankingVisibility = u.RankingVisibility.ToString(),
            IsDiscoverable = u.IsDiscoverable,
            RankingCount = rankingCounts.GetValueOrDefault(u.Id),
            FriendsCount = friendCounts.GetValueOrDefault(u.Id),
            CreatedAt = u.CreatedAt
        }).ToList();

        return Ok(result);
    }

    [HttpPut("users/{id}/role")]
    public async Task<ActionResult<AdminUserDto>> UpdateUserRole(int id, [FromBody] UpdateUserRoleDto dto)
    {
        if (!TryGetCurrentUserId(out var currentUserId))
        {
            return Unauthorized();
        }

        if (id == currentUserId)
        {
            return BadRequest("You cannot change your own admin role.");
        }

        var user = await _context.Users.FindAsync(id);
        if (user == null)
        {
            return NotFound("User not found.");
        }

        if (IsRootAdminEmail(user.Email))
        {
            return BadRequest("Root admin accounts cannot be modified.");
        }

        if (user.IsAdmin && !await IsCurrentUserRootAdminAsync(currentUserId))
        {
            return StatusCode(403, "Only a root admin can modify another admin account.");
        }

        user.IsAdmin = dto.IsAdmin;
        await _context.SaveChangesAsync();

        var rankingCount = await _context.UserMediaItems.CountAsync(r => r.UserId == id);
        var friendsCount = await _context.Friendships.CountAsync(f =>
            f.Status == FriendshipStatus.Accepted && (f.RequesterId == id || f.AddresseeId == id));

        return Ok(new AdminUserDto
        {
            Id = user.Id,
            Username = user.Username,
            Email = user.Email,
            IsAdmin = user.IsAdmin,
            IsRootAdmin = IsRootAdminEmail(user.Email),
            IsActive = user.IsActive,
            AvatarUrl = user.AvatarUrl,
            RankingVisibility = user.RankingVisibility.ToString(),
            IsDiscoverable = user.IsDiscoverable,
            RankingCount = rankingCount,
            FriendsCount = friendsCount,
            CreatedAt = user.CreatedAt
        });
    }

    [HttpPut("users/{id}/status")]
    public async Task<ActionResult<AdminUserDto>> UpdateUserStatus(int id, [FromBody] UpdateUserStatusDto dto)
    {
        if (!TryGetCurrentUserId(out var currentUserId))
        {
            return Unauthorized();
        }

        if (id == currentUserId)
        {
            return BadRequest("You cannot deactivate your own account.");
        }

        var user = await _context.Users.FindAsync(id);
        if (user == null)
        {
            return NotFound("User not found.");
        }

        if (IsRootAdminEmail(user.Email))
        {
            return BadRequest("Root admin accounts cannot be deactivated.");
        }

        if (user.IsAdmin && !await IsCurrentUserRootAdminAsync(currentUserId))
        {
            return StatusCode(403, "Only a root admin can change the status of another admin account.");
        }

        user.IsActive = dto.IsActive;
        await _context.SaveChangesAsync();

        var rankingCount = await _context.UserMediaItems.CountAsync(r => r.UserId == id);
        var friendsCount = await _context.Friendships.CountAsync(f =>
            f.Status == FriendshipStatus.Accepted && (f.RequesterId == id || f.AddresseeId == id));

        return Ok(new AdminUserDto
        {
            Id = user.Id,
            Username = user.Username,
            Email = user.Email,
            IsAdmin = user.IsAdmin,
            IsRootAdmin = IsRootAdminEmail(user.Email),
            IsActive = user.IsActive,
            AvatarUrl = user.AvatarUrl,
            RankingVisibility = user.RankingVisibility.ToString(),
            IsDiscoverable = user.IsDiscoverable,
            RankingCount = rankingCount,
            FriendsCount = friendsCount,
            CreatedAt = user.CreatedAt
        });
    }

    [HttpDelete("users/{id}")]
    public async Task<IActionResult> DeleteUser(int id)
    {
        if (!TryGetCurrentUserId(out var currentUserId))
        {
            return Unauthorized();
        }

        if (id == currentUserId)
        {
            return BadRequest("You cannot delete your own account from the admin panel.");
        }

        var user = await _context.Users.FindAsync(id);
        if (user == null)
        {
            return NotFound("User not found.");
        }

        if (IsRootAdminEmail(user.Email))
        {
            return BadRequest("Root admin accounts cannot be deleted.");
        }

        if (user.IsAdmin && !await IsCurrentUserRootAdminAsync(currentUserId))
        {
            return StatusCode(403, "Only a root admin can delete another admin account.");
        }

        if (user.IsActive)
        {
            return BadRequest("Deactivate the user account before permanently deleting it.");
        }

        _context.Users.Remove(user);
        await _context.SaveChangesAsync();

        return NoContent();
    }
}
