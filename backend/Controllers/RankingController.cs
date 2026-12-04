namespace backend.Controllers;

using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using backend.Data;
using backend.Models;
using backend.DTOs;

[ApiController]
[Route("api/[controller]")]
[Authorize]
public class RankingController : ControllerBase
{
    private readonly AppDbContext _context;

    public RankingController(AppDbContext context)
    {
        _context = context;
    }

    private bool TryGetCurrentUserId(out int userId)
    {
        var userIdClaim = User.FindFirstValue(ClaimTypes.NameIdentifier);
        return int.TryParse(userIdClaim, out userId);
    }

    private static WatchStatus ParseWatchStatus(string status)
    {
        var normalized = status.Trim().ToLower().Replace(" ", "").Replace("-", "");
        return normalized switch
        {
            "watching" => WatchStatus.Watching,
            "completed" => WatchStatus.Completed,
            "plantowatch" or "towatch" => WatchStatus.Planning,
            "dropped" => WatchStatus.Dropped,
            _ => WatchStatus.Planning
        };
    }

    private static string FormatWatchStatus(WatchStatus? status)
    {
        return status switch
        {
            WatchStatus.Watching => "Watching",
            WatchStatus.Completed => "Completed",
            WatchStatus.Planning => "To Watch",
            WatchStatus.Dropped => "Dropped",
            _ => "To Watch"
        };
    }

    private static MediaType ParseMediaType(string? type)
    {
        if (string.IsNullOrWhiteSpace(type)) return MediaType.Movie;
        return type.Trim().ToLower() switch
        {
            "series" or "tv" => MediaType.Series,
            "animation" => MediaType.Animation,
            "anime" => MediaType.Anime,
            "documentary" => MediaType.Documentary,
            _ => MediaType.Movie
        };
    }

    [HttpGet]
    public async Task<ActionResult<IEnumerable<RankingItemDto>>> GetRanking()
    {
        if (!TryGetCurrentUserId(out var currentUserId))
        {
            return Unauthorized();
        }

        var items = await _context.UserMediaItems
            .Include(u => u.MediaItem)
            .Where(u => u.UserId == currentUserId)
            .Select(u => new RankingItemDto
            {
                Id = u.Id,
                MediaItemId = u.MediaItemId,
                Title = u.MediaItem != null ? u.MediaItem.Title : "Unknown",
                Poster = u.MediaItem != null ? u.MediaItem.Poster : null,
                Year = u.MediaItem != null ? u.MediaItem.Year : null,
                WatchStatus = FormatWatchStatus(u.WatchStatus),
                Rating = u.Rating,
                Review = u.Review,
                MediaType = u.MediaItem != null ? u.MediaItem.MediaType.ToString() : "Movie"
            })
            .ToListAsync();

        return Ok(items);
    }

    [HttpPost]
    public async Task<ActionResult<RankingItemDto>> AddToRanking([FromBody] AddRankingDto dto)
    {
        if (!TryGetCurrentUserId(out var currentUserId))
        {
            return Unauthorized();
        }

        var userExists = await _context.Users.AnyAsync(u => u.Id == currentUserId);
        if (!userExists)
        {
            return Unauthorized("User not found.");
        }

        var parsedMediaType = ParseMediaType(dto.MediaType);
        var media = await _context.MediaItems.FirstOrDefaultAsync(m => m.Title == dto.Title && m.MediaType == parsedMediaType);
        if (media == null)
        {
            media = new MediaItem
            {
                Title = dto.Title,
                Poster = dto.Poster,
                Year = dto.Year,
                MediaType = parsedMediaType
            };
            _context.MediaItems.Add(media);
            await _context.SaveChangesAsync();
        }

        var userMedia = await _context.UserMediaItems
            .FirstOrDefaultAsync(u => u.UserId == currentUserId && u.MediaItemId == media.Id);

        var parsedStatus = ParseWatchStatus(dto.WatchStatus);

        if (userMedia == null)
        {
            userMedia = new UserMediaItem
            {
                UserId = currentUserId,
                MediaItemId = media.Id,
                WatchStatus = parsedStatus,
                Rating = dto.Rating,
                Review = dto.Review,
                WatchedAt = DateTime.UtcNow
            };
            _context.UserMediaItems.Add(userMedia);
        }
        else
        {
            userMedia.WatchStatus = parsedStatus;
            if (dto.Rating.HasValue)
            {
                userMedia.Rating = dto.Rating;
            }
            if (dto.Review != null)
            {
                userMedia.Review = dto.Review;
            }
        }

        await _context.SaveChangesAsync();

        var result = new RankingItemDto
        {
            Id = userMedia.Id,
            MediaItemId = media.Id,
            Title = media.Title,
            Poster = media.Poster,
            Year = media.Year,
            WatchStatus = FormatWatchStatus(userMedia.WatchStatus),
            Rating = userMedia.Rating,
            Review = userMedia.Review,
            MediaType = media.MediaType.ToString()
        };

        return Ok(result);
    }

    [HttpPut("{id}")]
    public async Task<ActionResult<RankingItemDto>> UpdateRanking(int id, [FromBody] UpdateRankingDto dto)
    {
        if (!TryGetCurrentUserId(out var currentUserId))
        {
            return Unauthorized();
        }

        var userMedia = await _context.UserMediaItems
            .Include(u => u.MediaItem)
            .FirstOrDefaultAsync(u => u.Id == id);

        if (userMedia == null)
        {
            return NotFound();
        }

        if (userMedia.UserId != currentUserId && !User.IsInRole("Admin"))
        {
            return Forbid();
        }

        userMedia.WatchStatus = ParseWatchStatus(dto.WatchStatus);
        if (dto.Rating.HasValue)
        {
            userMedia.Rating = dto.Rating.Value;
        }
        userMedia.Review = dto.Review;

        await _context.SaveChangesAsync();

        var result = new RankingItemDto
        {
            Id = userMedia.Id,
            MediaItemId = userMedia.MediaItemId,
            Title = userMedia.MediaItem != null ? userMedia.MediaItem.Title : "Unknown",
            Poster = userMedia.MediaItem != null ? userMedia.MediaItem.Poster : null,
            Year = userMedia.MediaItem != null ? userMedia.MediaItem.Year : null,
            WatchStatus = FormatWatchStatus(userMedia.WatchStatus),
            Rating = userMedia.Rating,
            Review = userMedia.Review,
            MediaType = userMedia.MediaItem != null ? userMedia.MediaItem.MediaType.ToString() : "Movie"
        };

        return Ok(result);
    }

    [HttpDelete("{id}")]
    public async Task<IActionResult> DeleteFromRanking(int id)
    {
        if (!TryGetCurrentUserId(out var currentUserId))
        {
            return Unauthorized();
        }

        var userMedia = await _context.UserMediaItems.FindAsync(id);
        if (userMedia == null)
        {
            return NotFound();
        }

        if (userMedia.UserId != currentUserId && !User.IsInRole("Admin"))
        {
            return Forbid();
        }

        _context.UserMediaItems.Remove(userMedia);
        await _context.SaveChangesAsync();

        return NoContent();
    }
}
