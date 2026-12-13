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
[Authorize]
public class FriendsController : ControllerBase
{
    private readonly AppDbContext _context;

    public FriendsController(AppDbContext context)
    {
        _context = context;
    }

    private bool TryGetCurrentUserId(out int userId)
    {
        var userIdClaim = User.FindFirstValue(ClaimTypes.NameIdentifier);
        return int.TryParse(userIdClaim, out userId);
    }

    private static bool CanViewRanking(RankingVisibility visibility, bool isOwnProfile, bool isFriend)
    {
        if (isOwnProfile) return true;
        return visibility switch
        {
            RankingVisibility.Public => true,
            RankingVisibility.FriendsOnly => isFriend,
            _ => false
        };
    }

    private static string FormatWatchStatus(WatchStatus? status) => status switch
    {
        WatchStatus.Watching => "Watching",
        WatchStatus.Completed => "Completed",
        WatchStatus.Planning => "To Watch",
        WatchStatus.Dropped => "Dropped",
        WatchStatus.OnHold => "On Hold",
        _ => "To Watch"
    };

    [HttpGet]
    public async Task<ActionResult<IEnumerable<FriendSummaryDto>>> GetFriends()
    {
        if (!TryGetCurrentUserId(out var currentUserId))
        {
            return Unauthorized();
        }

        var friendships = await _context.Friendships
            .Include(f => f.Requester)
            .Include(f => f.Addressee)
            .Where(f => f.Status == FriendshipStatus.Accepted &&
                        f.Requester.IsActive && f.Addressee.IsActive &&
                        (f.RequesterId == currentUserId || f.AddresseeId == currentUserId))
            .ToListAsync();

        var myMediaIds = (await _context.UserMediaItems
            .Where(u => u.UserId == currentUserId)
            .Select(u => u.MediaItemId)
            .ToListAsync())
            .ToHashSet();

        var friendUserIds = friendships
            .Select(f => f.RequesterId == currentUserId ? f.AddresseeId : f.RequesterId)
            .Distinct()
            .ToList();

        var friendsMediaByUser = await _context.UserMediaItems
            .Where(u => friendUserIds.Contains(u.UserId))
            .Select(u => new { u.UserId, u.MediaItemId })
            .ToListAsync();

        var mediaLookup = friendsMediaByUser
            .GroupBy(x => x.UserId)
            .ToDictionary(g => g.Key, g => g.Select(x => x.MediaItemId).ToHashSet());

        var result = friendships.Select(f =>
        {
            var other = f.RequesterId == currentUserId ? f.Addressee : f.Requester;
            var otherMedia = mediaLookup.GetValueOrDefault(other.Id) ?? new HashSet<int>();
            var canView = CanViewRanking(other.RankingVisibility, false, true);

            return new FriendSummaryDto
            {
                FriendshipId = f.Id,
                UserId = other.Id,
                Username = other.Username,
                Bio = other.Bio,
                AvatarUrl = other.AvatarUrl,
                RankingVisibility = other.RankingVisibility.ToString(),
                TotalTitlesCount = canView ? otherMedia.Count : 0,
                MutualTitlesCount = canView ? otherMedia.Count(id => myMediaIds.Contains(id)) : 0,
                CanViewRanking = canView
            };
        })
        .OrderBy(f => f.Username)
        .ToList();

        return Ok(result);
    }

    [HttpGet("requests")]
    public async Task<ActionResult<IEnumerable<FriendRequestDto>>> GetFriendRequests()
    {
        if (!TryGetCurrentUserId(out var currentUserId))
        {
            return Unauthorized();
        }

        var pending = await _context.Friendships
            .Include(f => f.Requester)
            .Include(f => f.Addressee)
            .Where(f => f.Status == FriendshipStatus.Pending &&
                        f.Requester.IsActive && f.Addressee.IsActive &&
                        (f.RequesterId == currentUserId || f.AddresseeId == currentUserId))
            .OrderByDescending(f => f.CreatedAt)
            .ToListAsync();

        var result = pending.Select(f =>
        {
            var isIncoming = f.AddresseeId == currentUserId;
            var other = isIncoming ? f.Requester : f.Addressee;

            return new FriendRequestDto
            {
                FriendshipId = f.Id,
                UserId = other.Id,
                Username = other.Username,
                Bio = other.Bio,
                AvatarUrl = other.AvatarUrl,
                Direction = isIncoming ? "Incoming" : "Outgoing",
                CreatedAt = f.CreatedAt
            };
        }).ToList();

        return Ok(result);
    }

    [HttpGet("search")]
    public async Task<ActionResult<PagedResultDto<UserSearchResultDto>>> SearchUsers(
        [FromQuery] string? query,
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 10)
    {
        if (!TryGetCurrentUserId(out var currentUserId))
        {
            return Unauthorized();
        }

        page = Math.Max(1, page);
        pageSize = Math.Clamp(pageSize, 1, 50);

        var trimmed = query?.Trim() ?? string.Empty;
        IQueryable<User> usersQuery = _context.Users
            .Where(u => u.Id != currentUserId && u.IsActive && u.IsDiscoverable);

        if (!string.IsNullOrWhiteSpace(trimmed))
        {
            var lowered = trimmed.ToLower();
            usersQuery = usersQuery.Where(u => u.Username.ToLower().Contains(lowered));
        }

        var totalResults = await usersQuery.CountAsync();
        var totalPages = Math.Max(1, (int)Math.Ceiling(totalResults / (double)pageSize));

        var users = await usersQuery
            .OrderBy(u => u.Username)
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .ToListAsync();

        var userIds = users.Select(u => u.Id).ToList();

        var relationships = await _context.Friendships
            .Where(f => (f.RequesterId == currentUserId && userIds.Contains(f.AddresseeId)) ||
                        (f.AddresseeId == currentUserId && userIds.Contains(f.RequesterId)))
            .ToListAsync();

        var myMediaIds = (await _context.UserMediaItems
            .Where(u => u.UserId == currentUserId)
            .Select(u => u.MediaItemId)
            .ToListAsync())
            .ToHashSet();

        var otherMediaByUser = await _context.UserMediaItems
            .Where(u => userIds.Contains(u.UserId))
            .Select(u => new { u.UserId, u.MediaItemId })
            .ToListAsync();

        var mediaLookup = otherMediaByUser
            .GroupBy(x => x.UserId)
            .ToDictionary(g => g.Key, g => g.Select(x => x.MediaItemId).ToHashSet());

        var results = users.Select(u =>
        {
            var rel = relationships.FirstOrDefault(f =>
                (f.RequesterId == currentUserId && f.AddresseeId == u.Id) ||
                (f.AddresseeId == currentUserId && f.RequesterId == u.Id));

            string status = "None";
            if (rel != null)
            {
                if (rel.Status == FriendshipStatus.Accepted)
                {
                    status = "Friends";
                }
                else
                {
                    status = rel.RequesterId == currentUserId ? "PendingSent" : "PendingReceived";
                }
            }

            var isFriend = status == "Friends";
            var canView = CanViewRanking(u.RankingVisibility, false, isFriend);
            var otherMedia = mediaLookup.GetValueOrDefault(u.Id) ?? new HashSet<int>();

            return new UserSearchResultDto
            {
                UserId = u.Id,
                Username = u.Username,
                Bio = u.Bio,
                AvatarUrl = u.AvatarUrl,
                RankingVisibility = u.RankingVisibility.ToString(),
                RelationshipStatus = status,
                FriendshipId = rel?.Id,
                MutualTitlesCount = canView ? otherMedia.Count(id => myMediaIds.Contains(id)) : 0,
                CanViewRanking = canView
            };
        }).ToList();

        return Ok(new PagedResultDto<UserSearchResultDto>
        {
            Page = page,
            TotalPages = totalPages,
            TotalResults = totalResults,
            Results = results
        });
    }

    [HttpPost("request/{targetUserId}")]
    public async Task<IActionResult> SendFriendRequest(int targetUserId)
    {
        if (!TryGetCurrentUserId(out var currentUserId))
        {
            return Unauthorized();
        }

        if (targetUserId == currentUserId)
        {
            return BadRequest("You cannot add yourself as a friend.");
        }

        var targetUser = await _context.Users.FindAsync(targetUserId);
        if (targetUser == null || !targetUser.IsActive)
        {
            return NotFound("User not found.");
        }

        var existing = await _context.Friendships.FirstOrDefaultAsync(f =>
            (f.RequesterId == currentUserId && f.AddresseeId == targetUserId) ||
            (f.RequesterId == targetUserId && f.AddresseeId == currentUserId));

        if (existing != null)
        {
            if (existing.Status == FriendshipStatus.Accepted)
            {
                return Conflict("You are already friends with this user.");
            }

            if (existing.RequesterId == currentUserId)
            {
                return Conflict("Friend request already sent.");
            }

            // The other user already sent a request -> accept immediately
            existing.Status = FriendshipStatus.Accepted;
            await _context.SaveChangesAsync();
            return Ok(new { friendshipId = existing.Id, status = "Friends" });
        }

        if (!targetUser.IsDiscoverable)
        {
            return BadRequest("This user does not accept friend requests.");
        }

        var friendship = new Friendship
        {
            RequesterId = currentUserId,
            AddresseeId = targetUserId,
            Status = FriendshipStatus.Pending,
            CreatedAt = DateTime.UtcNow
        };

        _context.Friendships.Add(friendship);
        try
        {
            await _context.SaveChangesAsync();
        }
        catch (DbUpdateException)
        {
            return Conflict("Friend request already exists.");
        }

        return Ok(new { friendshipId = friendship.Id, status = "PendingSent" });
    }

    [HttpPost("accept/{friendshipId}")]
    public async Task<IActionResult> AcceptFriendRequest(int friendshipId)
    {
        if (!TryGetCurrentUserId(out var currentUserId))
        {
            return Unauthorized();
        }

        var friendship = await _context.Friendships
            .Include(f => f.Requester)
            .FirstOrDefaultAsync(f => f.Id == friendshipId);
        if (friendship == null)
        {
            return NotFound("Friend request not found.");
        }

        if (friendship.AddresseeId != currentUserId)
        {
            return Forbid();
        }

        if (!friendship.Requester.IsActive)
        {
            return BadRequest("This user account is no longer active.");
        }

        if (friendship.Status == FriendshipStatus.Accepted)
        {
            return Ok(new { friendshipId = friendship.Id, status = "Friends" });
        }

        friendship.Status = FriendshipStatus.Accepted;
        await _context.SaveChangesAsync();

        return Ok(new { friendshipId = friendship.Id, status = "Friends" });
    }

    [HttpDelete("{friendshipId}")]
    public async Task<IActionResult> RemoveFriendship(int friendshipId)
    {
        if (!TryGetCurrentUserId(out var currentUserId))
        {
            return Unauthorized();
        }

        var friendship = await _context.Friendships.FindAsync(friendshipId);
        if (friendship == null)
        {
            return NotFound("Friendship not found.");
        }

        if (friendship.RequesterId != currentUserId && friendship.AddresseeId != currentUserId)
        {
            return Forbid();
        }

        _context.Friendships.Remove(friendship);
        await _context.SaveChangesAsync();

        return NoContent();
    }

    [HttpGet("{targetUserId}/profile")]
    public async Task<ActionResult<UserProfileViewDto>> GetUserProfile(int targetUserId)
    {
        if (!TryGetCurrentUserId(out var currentUserId))
        {
            return Unauthorized();
        }

        var targetUser = await _context.Users.FindAsync(targetUserId);
        if (targetUser == null || !targetUser.IsActive)
        {
            return NotFound("User not found.");
        }

        var isOwnProfile = targetUserId == currentUserId;
        Friendship? rel = null;
        string relStatus = "None";

        if (!isOwnProfile)
        {
            rel = await _context.Friendships.FirstOrDefaultAsync(f =>
                (f.RequesterId == currentUserId && f.AddresseeId == targetUserId) ||
                (f.RequesterId == targetUserId && f.AddresseeId == currentUserId));

            if (rel != null)
            {
                relStatus = rel.Status == FriendshipStatus.Accepted
                    ? "Friends"
                    : (rel.RequesterId == currentUserId ? "PendingSent" : "PendingReceived");
            }
        }

        var isFriend = relStatus == "Friends";
        var canView = CanViewRanking(targetUser.RankingVisibility, isOwnProfile, isFriend);
        var canViewFriends = isOwnProfile || (isFriend && targetUser.FriendsListVisibility == FriendsListVisibility.FriendsOnly);

        var ranking = new List<RankingItemDto>();
        var friendsList = new List<ProfileFriendDto>();
        int mutualCount = 0;

        if (canView)
        {
            var targetEntries = await _context.UserMediaItems
                .Include(u => u.MediaItem)
                .Where(u => u.UserId == targetUserId)
                .ToListAsync();

            ranking = targetEntries
                .Select(u => new RankingItemDto
                {
                    Id = u.Id,
                    MediaItemId = u.MediaItemId,
                    TmdbId = u.MediaItem != null ? u.MediaItem.TmdbId : null,
                    Title = u.MediaItem != null ? u.MediaItem.Title : "Unknown",
                    Poster = u.MediaItem != null ? u.MediaItem.Poster : null,
                    Year = u.MediaItem != null ? u.MediaItem.Year : null,
                    WatchStatus = FormatWatchStatus(u.WatchStatus),
                    Rating = u.Rating,
                    Review = u.Review,
                    MediaType = u.MediaItem != null ? u.MediaItem.MediaType.ToString() : "Movie",
                    Category = u.MediaItem != null ? u.MediaItem.GetCategory() : "Movie"
                })
                .ToList();

            if (!isOwnProfile && ranking.Count > 0)
            {
                var myMediaIds = (await _context.UserMediaItems
                    .Where(u => u.UserId == currentUserId)
                    .Select(u => u.MediaItemId)
                    .ToListAsync())
                    .ToHashSet();

                mutualCount = ranking.Count(r => myMediaIds.Contains(r.MediaItemId));
            }

            var seriesTmdbIds = ranking
                .Where(r => r.TmdbId.HasValue && r.MediaType.Equals("Series", StringComparison.OrdinalIgnoreCase))
                .Select(r => r.TmdbId!.Value)
                .Distinct()
                .ToList();

            if (seriesTmdbIds.Count > 0)
            {
                var seasonRatings = await _context.UserSeasonRatings
                    .Where(s => s.UserId == targetUserId && seriesTmdbIds.Contains(s.SeriesTmdbId))
                    .OrderBy(s => s.SeasonNumber)
                    .ToListAsync();

                var episodeRatings = await _context.UserEpisodeRatings
                    .Where(e => e.UserId == targetUserId && seriesTmdbIds.Contains(e.SeriesTmdbId))
                    .OrderBy(e => e.SeasonNumber)
                    .ThenBy(e => e.EpisodeNumber)
                    .ToListAsync();

                var seasonsBySeries = seasonRatings
                    .GroupBy(s => s.SeriesTmdbId)
                    .ToDictionary(g => g.Key, g => g.Select(s => new SeasonRatingDto
                    {
                        SeasonNumber = s.SeasonNumber,
                        Rating = s.Rating,
                        UpdatedAt = s.UpdatedAt
                    }).ToList());

                var episodesBySeries = episodeRatings
                    .GroupBy(e => e.SeriesTmdbId)
                    .ToDictionary(g => g.Key, g => g.Select(e => new EpisodeRatingDto
                    {
                        SeasonNumber = e.SeasonNumber,
                        EpisodeNumber = e.EpisodeNumber,
                        IsWatched = e.IsWatched,
                        Rating = e.Rating,
                        UpdatedAt = e.UpdatedAt
                    }).ToList());

                foreach (var item in ranking)
                {
                    if (item.TmdbId.HasValue && item.MediaType.Equals("Series", StringComparison.OrdinalIgnoreCase))
                    {
                        item.SeasonRatings = seasonsBySeries.GetValueOrDefault(item.TmdbId.Value) ?? new List<SeasonRatingDto>();
                        item.EpisodeRatings = episodesBySeries.GetValueOrDefault(item.TmdbId.Value) ?? new List<EpisodeRatingDto>();
                    }
                }
            }
        }

        if (canViewFriends)
        {
            var targetFriendships = await _context.Friendships
                .Include(f => f.Requester)
                .Include(f => f.Addressee)
                .Where(f => f.Status == FriendshipStatus.Accepted &&
                            f.Requester.IsActive && f.Addressee.IsActive &&
                            (f.RequesterId == targetUserId || f.AddresseeId == targetUserId))
                .ToListAsync();

            friendsList = targetFriendships
                .Select(f =>
                {
                    var other = f.RequesterId == targetUserId ? f.Addressee : f.Requester;
                    return new ProfileFriendDto
                    {
                        UserId = other.Id,
                        Username = other.Username,
                        Bio = other.Bio,
                        AvatarUrl = other.AvatarUrl
                    };
                })
                .OrderBy(f => f.Username)
                .ToList();
        }

        return Ok(new UserProfileViewDto
        {
            UserId = targetUser.Id,
            Username = targetUser.Username,
            Bio = targetUser.Bio,
            AvatarUrl = targetUser.AvatarUrl,
            BannerUrl = targetUser.BannerUrl,
            RankingVisibility = targetUser.RankingVisibility.ToString(),
            FriendsListVisibility = targetUser.FriendsListVisibility.ToString(),
            IsDiscoverable = targetUser.IsDiscoverable,
            RelationshipStatus = relStatus,
            FriendshipId = rel?.Id,
            IsOwnProfile = isOwnProfile,
            CanViewRanking = canView,
            CanViewFriends = canViewFriends,
            TotalTitlesCount = canView ? ranking.Count : 0,
            MutualTitlesCount = mutualCount,
            FriendsCount = canViewFriends ? friendsList.Count : 0,
            Ranking = ranking,
            Friends = friendsList
        });
    }
}
