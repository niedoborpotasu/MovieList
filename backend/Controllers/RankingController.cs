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

    private static bool TryParseWatchStatus(string? status, out WatchStatus result)
    {
        if (string.IsNullOrWhiteSpace(status))
        {
            result = default;
            return false;
        }

        var normalized = status.Trim().ToLower().Replace(" ", "").Replace("-", "").Replace("_", "");
        switch (normalized)
        {
            case "watching":
                result = WatchStatus.Watching;
                return true;
            case "completed":
                result = WatchStatus.Completed;
                return true;
            case "planning":
            case "plantowatch":
            case "towatch":
                result = WatchStatus.Planning;
                return true;
            case "dropped":
                result = WatchStatus.Dropped;
                return true;
            case "onhold":
                result = WatchStatus.OnHold;
                return true;
            default:
                result = default;
                return false;
        }
    }

    private static string FormatWatchStatus(WatchStatus? status)
    {
        return status switch
        {
            WatchStatus.Watching => "Watching",
            WatchStatus.Completed => "Completed",
            WatchStatus.Planning => "To Watch",
            WatchStatus.Dropped => "Dropped",
            WatchStatus.OnHold => "On Hold",
            _ => "To Watch"
        };
    }

    private const int MaxReviewLength = 200;

    private static string? ValidateRating(double? rating)
    {
        if (!rating.HasValue)
        {
            return null;
        }

        if (double.IsNaN(rating.Value) || double.IsInfinity(rating.Value) || rating.Value < 1 || rating.Value > 10)
        {
            return "Rating must be between 1 and 10.";
        }

        return null;
    }

    private static string? ValidateReview(string? review)
    {
        if (!string.IsNullOrEmpty(review) && review.Trim().Length > MaxReviewLength)
        {
            return $"Review cannot exceed {MaxReviewLength} characters.";
        }

        return null;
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

        if (string.IsNullOrWhiteSpace(dto.Title))
        {
            return BadRequest("Title is required.");
        }

        if (!TryParseWatchStatus(dto.WatchStatus, out var parsedStatus))
        {
            return BadRequest("Invalid watch status. Allowed values: Watching, Completed, To Watch, Dropped, On Hold.");
        }

        var ratingError = ValidateRating(dto.Rating);
        if (ratingError != null)
        {
            return BadRequest(ratingError);
        }

        var reviewError = ValidateReview(dto.Review);
        if (reviewError != null)
        {
            return BadRequest(reviewError);
        }

        var userExists = await _context.Users.AnyAsync(u => u.Id == currentUserId);
        if (!userExists)
        {
            return Unauthorized("User not found.");
        }

        var trimmedTitle = dto.Title.Trim();
        var parsedMediaType = ParseMediaType(dto.MediaType);
        var media = await _context.MediaItems.FirstOrDefaultAsync(m => m.Title == trimmedTitle && m.MediaType == parsedMediaType);
        if (media == null)
        {
            media = new MediaItem
            {
                Title = trimmedTitle,
                Poster = dto.Poster,
                Year = dto.Year,
                MediaType = parsedMediaType
            };
            _context.MediaItems.Add(media);
            await _context.SaveChangesAsync();
        }

        var userMedia = await _context.UserMediaItems
            .FirstOrDefaultAsync(u => u.UserId == currentUserId && u.MediaItemId == media.Id);

        var normalizedRating = dto.Rating.HasValue ? Math.Round(dto.Rating.Value, 1) : (double?)null;
        var shouldSetWatchedAt = parsedStatus is WatchStatus.Watching or WatchStatus.Completed;

        if (userMedia == null)
        {
            userMedia = new UserMediaItem
            {
                UserId = currentUserId,
                MediaItemId = media.Id,
                WatchStatus = parsedStatus,
                Rating = normalizedRating,
                Review = string.IsNullOrWhiteSpace(dto.Review) ? null : dto.Review.Trim(),
                WatchedAt = shouldSetWatchedAt ? DateTime.UtcNow : null
            };
            _context.UserMediaItems.Add(userMedia);
        }
        else
        {
            userMedia.WatchStatus = parsedStatus;
            userMedia.Rating = normalizedRating;
            if (dto.Review != null)
            {
                userMedia.Review = string.IsNullOrWhiteSpace(dto.Review) ? null : dto.Review.Trim();
            }
            if (shouldSetWatchedAt && userMedia.WatchedAt == null)
            {
                userMedia.WatchedAt = DateTime.UtcNow;
            }
            else if (parsedStatus == WatchStatus.Planning)
            {
                userMedia.WatchedAt = null;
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

        if (!TryParseWatchStatus(dto.WatchStatus, out var parsedStatus))
        {
            return BadRequest("Invalid watch status. Allowed values: Watching, Completed, To Watch, Dropped, On Hold.");
        }

        var ratingError = ValidateRating(dto.Rating);
        if (ratingError != null)
        {
            return BadRequest(ratingError);
        }

        var reviewError = ValidateReview(dto.Review);
        if (reviewError != null)
        {
            return BadRequest(reviewError);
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

        userMedia.WatchStatus = parsedStatus;
        userMedia.Rating = dto.Rating.HasValue ? Math.Round(dto.Rating.Value, 1) : null;
        userMedia.Review = string.IsNullOrWhiteSpace(dto.Review) ? null : dto.Review.Trim();

        if (parsedStatus is WatchStatus.Watching or WatchStatus.Completed && userMedia.WatchedAt == null)
        {
            userMedia.WatchedAt = DateTime.UtcNow;
        }
        else if (parsedStatus == WatchStatus.Planning)
        {
            userMedia.WatchedAt = null;
        }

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
