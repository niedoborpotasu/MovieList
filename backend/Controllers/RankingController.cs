namespace backend.Controllers;

using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using backend.Data;
using backend.Models;
using backend.DTOs;
using backend.Services;

[ApiController]
[Route("api/[controller]")]
[Authorize]
public class RankingController : ControllerBase
{
    private readonly AppDbContext _context;
    private readonly TmdbService _tmdbService;
    private readonly RecommendationService _recommendationService;

    public RankingController(
        AppDbContext context,
        TmdbService tmdbService,
        RecommendationService recommendationService)
    {
        _context = context;
        _tmdbService = tmdbService;
        _recommendationService = recommendationService;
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
            _ => MediaType.Movie
        };
    }

    private static int? ParseYear(string? dateString)
    {
        if (string.IsNullOrWhiteSpace(dateString) || dateString.Length < 4)
        {
            return null;
        }

        return int.TryParse(dateString[..4], out var year) ? year : null;
    }

    private async Task AttachSeriesBreakdownsAsync(int userId, List<RankingItemDto> items)
    {
        var seriesTmdbIds = items
            .Where(i => i.TmdbId.HasValue && i.MediaType.Equals("Series", StringComparison.OrdinalIgnoreCase))
            .Select(i => i.TmdbId!.Value)
            .Distinct()
            .ToList();

        if (seriesTmdbIds.Count == 0)
        {
            return;
        }

        var seasonRatings = await _context.UserSeasonRatings
            .Where(s => s.UserId == userId && seriesTmdbIds.Contains(s.SeriesTmdbId))
            .OrderBy(s => s.SeasonNumber)
            .ToListAsync();

        var episodeRatings = await _context.UserEpisodeRatings
            .Where(e => e.UserId == userId && seriesTmdbIds.Contains(e.SeriesTmdbId))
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

        foreach (var item in items)
        {
            if (item.TmdbId.HasValue && item.MediaType.Equals("Series", StringComparison.OrdinalIgnoreCase))
            {
                item.SeasonRatings = seasonsBySeries.GetValueOrDefault(item.TmdbId.Value) ?? new List<SeasonRatingDto>();
                item.EpisodeRatings = episodesBySeries.GetValueOrDefault(item.TmdbId.Value) ?? new List<EpisodeRatingDto>();
            }
        }
    }

    private const int AnimationGenreId = 16;

    private static bool HasValidPosterUrl(string? poster) =>
        !string.IsNullOrWhiteSpace(poster) &&
        (poster.StartsWith("https://", StringComparison.OrdinalIgnoreCase) ||
         poster.StartsWith("http://", StringComparison.OrdinalIgnoreCase));

    private async Task<(string? Poster, bool IsAnimation, string? OriginalLanguage)?> TryResolveTmdbMetadataAsync(
        int tmdbId,
        MediaType mediaType)
    {
        try
        {
            if (mediaType == MediaType.Series)
            {
                var show = await _tmdbService.GetTvShowDetailsAsync(tmdbId);
                if (show == null) return null;
                var poster = !string.IsNullOrWhiteSpace(show.PosterPath)
                    ? $"https://image.tmdb.org/t/p/w500{show.PosterPath}"
                    : null;
                var isAnim = show.Genres.Any(g => g.Id == AnimationGenreId);
                return (poster, isAnim, show.OriginalLanguage);
            }

            var movie = await _tmdbService.GetMovieDetailsAsync(tmdbId);
            if (movie == null) return null;
            var moviePoster = !string.IsNullOrWhiteSpace(movie.PosterPath)
                ? $"https://image.tmdb.org/t/p/w500{movie.PosterPath}"
                : null;
            var isMovieAnim = movie.Genres.Any(g => g.Id == AnimationGenreId);
            return (moviePoster, isMovieAnim, movie.OriginalLanguage);
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
        {
            return null;
        }
    }

    [HttpGet]
    public async Task<ActionResult<IEnumerable<RankingItemDto>>> GetRanking()
    {
        if (!TryGetCurrentUserId(out var currentUserId))
        {
            return Unauthorized();
        }

        var userItems = await _context.UserMediaItems
            .Include(u => u.MediaItem)
            .Where(u => u.UserId == currentUserId)
            .ToListAsync();

        var updatedMetadata = false;
        foreach (var entry in userItems)
        {
            if (entry.MediaItem != null
                && entry.MediaItem.TmdbId.HasValue
                && (!HasValidPosterUrl(entry.MediaItem.Poster) || string.IsNullOrWhiteSpace(entry.MediaItem.OriginalLanguage)))
            {
                var meta = await TryResolveTmdbMetadataAsync(
                    entry.MediaItem.TmdbId.Value,
                    entry.MediaItem.MediaType);

                if (meta != null)
                {
                    if (!HasValidPosterUrl(entry.MediaItem.Poster) && HasValidPosterUrl(meta.Value.Poster))
                    {
                        entry.MediaItem.Poster = meta.Value.Poster;
                        updatedMetadata = true;
                    }

                    if (string.IsNullOrWhiteSpace(entry.MediaItem.OriginalLanguage))
                    {
                        entry.MediaItem.IsAnimation = meta.Value.IsAnimation;
                        entry.MediaItem.OriginalLanguage = string.IsNullOrWhiteSpace(meta.Value.OriginalLanguage)
                            ? "unknown"
                            : meta.Value.OriginalLanguage.Trim().ToLowerInvariant();
                        updatedMetadata = true;
                    }
                }
            }
        }

        if (updatedMetadata)
        {
            await _context.SaveChangesAsync();
        }

        var items = userItems.Select(u => new RankingItemDto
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
        }).ToList();

        await AttachSeriesBreakdownsAsync(currentUserId, items);
        return Ok(items);
    }

    [HttpGet("by-tmdb")]
    public async Task<ActionResult<RankingItemDto>> GetByTmdbId([FromQuery] int tmdbId, [FromQuery] string? mediaType)
    {
        if (!TryGetCurrentUserId(out var currentUserId))
        {
            return Unauthorized();
        }

        if (tmdbId <= 0)
        {
            return BadRequest("Invalid TMDB ID.");
        }

        var parsedMediaType = ParseMediaType(mediaType);

        var entry = await _context.UserMediaItems
            .Include(u => u.MediaItem)
            .FirstOrDefaultAsync(u => u.UserId == currentUserId
                && u.MediaItem != null
                && u.MediaItem.TmdbId == tmdbId
                && u.MediaItem.MediaType == parsedMediaType);

        if (entry == null || entry.MediaItem == null)
        {
            return NoContent();
        }

        return Ok(new RankingItemDto
        {
            Id = entry.Id,
            MediaItemId = entry.MediaItemId,
            TmdbId = entry.MediaItem.TmdbId,
            Title = entry.MediaItem.Title,
            Poster = entry.MediaItem.Poster,
            Year = entry.MediaItem.Year,
            WatchStatus = FormatWatchStatus(entry.WatchStatus),
            Rating = entry.Rating,
            Review = entry.Review,
            MediaType = entry.MediaItem.MediaType.ToString(),
            Category = entry.MediaItem.GetCategory()
        });
    }

    [HttpPost]
    public async Task<ActionResult<RankingItemDto>> AddToRanking([FromBody] AddRankingDto dto)
    {
        if (!TryGetCurrentUserId(out var currentUserId))
        {
            return Unauthorized();
        }

        if (dto.TmdbId.HasValue && dto.TmdbId.Value <= 0)
        {
            return BadRequest("Invalid TMDB ID.");
        }

        if (!dto.TmdbId.HasValue && string.IsNullOrWhiteSpace(dto.Title))
        {
            return BadRequest("Either TmdbId or Title is required.");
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

        var parsedMediaType = ParseMediaType(dto.MediaType);
        MediaItem? media = null;

        if (dto.TmdbId.HasValue)
        {
            var tmdbId = dto.TmdbId.Value;
            media = await _context.MediaItems
                .FirstOrDefaultAsync(m => m.TmdbId == tmdbId && m.MediaType == parsedMediaType);

            if (media != null && (!HasValidPosterUrl(media.Poster) || string.IsNullOrWhiteSpace(media.OriginalLanguage)))
            {
                var meta = await TryResolveTmdbMetadataAsync(tmdbId, parsedMediaType);
                var needsSave = false;

                if (!HasValidPosterUrl(media.Poster))
                {
                    var repairedPoster = meta?.Poster;
                    if (!HasValidPosterUrl(repairedPoster) && HasValidPosterUrl(dto.Poster))
                    {
                        repairedPoster = dto.Poster;
                    }

                    if (HasValidPosterUrl(repairedPoster))
                    {
                        media.Poster = repairedPoster;
                        needsSave = true;
                    }
                }

                if (string.IsNullOrWhiteSpace(media.OriginalLanguage) && meta != null)
                {
                    media.IsAnimation = meta.Value.IsAnimation;
                    media.OriginalLanguage = string.IsNullOrWhiteSpace(meta.Value.OriginalLanguage)
                        ? "unknown"
                        : meta.Value.OriginalLanguage.Trim().ToLowerInvariant();
                    needsSave = true;
                }

                if (needsSave)
                {
                    await _context.SaveChangesAsync();
                }
            }
            else if (media == null)
            {
                string? resolvedTitle = null;
                string? resolvedPoster = null;
                int? resolvedYear = null;
                var resolvedIsAnimation = false;
                string? resolvedLanguage = null;

                try
                {
                    if (parsedMediaType == MediaType.Series)
                    {
                        var show = await _tmdbService.GetTvShowDetailsAsync(tmdbId);
                        if (show == null)
                        {
                            return BadRequest("Title not found on TMDB.");
                        }
                        resolvedTitle = show.Name;
                        resolvedPoster = !string.IsNullOrWhiteSpace(show.PosterPath)
                            ? $"https://image.tmdb.org/t/p/w500{show.PosterPath}"
                            : null;
                        resolvedYear = ParseYear(show.FirstAirDate);
                        resolvedIsAnimation = show.Genres.Any(g => g.Id == AnimationGenreId);
                        resolvedLanguage = string.IsNullOrWhiteSpace(show.OriginalLanguage)
                            ? "unknown"
                            : show.OriginalLanguage.Trim().ToLowerInvariant();
                    }
                    else
                    {
                        var movie = await _tmdbService.GetMovieDetailsAsync(tmdbId);
                        if (movie == null)
                        {
                            return BadRequest("Title not found on TMDB.");
                        }
                        resolvedTitle = movie.Title;
                        resolvedPoster = !string.IsNullOrWhiteSpace(movie.PosterPath)
                            ? $"https://image.tmdb.org/t/p/w500{movie.PosterPath}"
                            : null;
                        resolvedYear = ParseYear(movie.ReleaseDate);
                        resolvedIsAnimation = movie.Genres.Any(g => g.Id == AnimationGenreId);
                        resolvedLanguage = string.IsNullOrWhiteSpace(movie.OriginalLanguage)
                            ? "unknown"
                            : movie.OriginalLanguage.Trim().ToLowerInvariant();
                    }
                }
                catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
                {
                    if (string.IsNullOrWhiteSpace(dto.Title))
                    {
                        return StatusCode(502, "Unable to verify title with TMDB.");
                    }
                }

                var finalTitle = !string.IsNullOrWhiteSpace(resolvedTitle)
                    ? resolvedTitle.Trim()
                    : dto.Title.Trim();
                var finalPoster = resolvedPoster ?? dto.Poster;
                var finalYear = resolvedYear ?? dto.Year;

                if (string.IsNullOrWhiteSpace(finalTitle))
                {
                    return BadRequest("Title not found on TMDB.");
                }

                // Upgrade a legacy record without TmdbId if title, type, and year match
                media = await _context.MediaItems.FirstOrDefaultAsync(m =>
                    m.TmdbId == null &&
                    m.Title == finalTitle &&
                    m.MediaType == parsedMediaType &&
                    m.Year == finalYear);

                if (media != null)
                {
                    media.TmdbId = tmdbId;
                    if (!HasValidPosterUrl(media.Poster) && HasValidPosterUrl(finalPoster))
                    {
                        media.Poster = finalPoster;
                    }
                    if (!string.IsNullOrWhiteSpace(resolvedLanguage))
                    {
                        media.IsAnimation = resolvedIsAnimation;
                        media.OriginalLanguage = resolvedLanguage;
                    }
                }
                else
                {
                    media = new MediaItem
                    {
                        TmdbId = tmdbId,
                        Title = finalTitle,
                        Poster = finalPoster,
                        Year = finalYear,
                        MediaType = parsedMediaType,
                        IsAnimation = resolvedIsAnimation,
                        OriginalLanguage = resolvedLanguage
                    };
                    _context.MediaItems.Add(media);
                }

                try
                {
                    await _context.SaveChangesAsync();
                }
                catch (DbUpdateException)
                {
                    _context.Entry(media).State = EntityState.Detached;
                    media = await _context.MediaItems
                        .FirstOrDefaultAsync(m => m.TmdbId == tmdbId && m.MediaType == parsedMediaType);
                    if (media == null)
                    {
                        return Conflict("Could not save media item due to a concurrent update.");
                    }
                }
            }
        }
        else
        {
            var trimmedTitle = dto.Title.Trim();
            media = await _context.MediaItems
                .FirstOrDefaultAsync(m => m.Title == trimmedTitle && m.MediaType == parsedMediaType && m.Year == dto.Year);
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
        }

        var userMedia = await _context.UserMediaItems
            .FirstOrDefaultAsync(u => u.UserId == currentUserId && u.MediaItemId == media.Id);

        var normalizedRating = parsedStatus == WatchStatus.Planning
            ? (double?)null
            : (dto.Rating.HasValue ? Math.Round(dto.Rating.Value, 1) : (double?)null);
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

        try
        {
            await _context.SaveChangesAsync();
            _recommendationService.InvalidateModelCache();
        }
        catch (DbUpdateException)
        {
            return Conflict("This title is already in your ranking.");
        }

        var result = new RankingItemDto
        {
            Id = userMedia.Id,
            MediaItemId = media.Id,
            TmdbId = media.TmdbId,
            Title = media.Title,
            Poster = media.Poster,
            Year = media.Year,
            WatchStatus = FormatWatchStatus(userMedia.WatchStatus),
            Rating = userMedia.Rating,
            Review = userMedia.Review,
            MediaType = media.MediaType.ToString(),
            Category = media.GetCategory()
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
        userMedia.Rating = parsedStatus == WatchStatus.Planning
            ? null
            : (dto.Rating.HasValue ? Math.Round(dto.Rating.Value, 1) : null);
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
        _recommendationService.InvalidateModelCache();

        var result = new RankingItemDto
        {
            Id = userMedia.Id,
            MediaItemId = userMedia.MediaItemId,
            TmdbId = userMedia.MediaItem != null ? userMedia.MediaItem.TmdbId : null,
            Title = userMedia.MediaItem != null ? userMedia.MediaItem.Title : "Unknown",
            Poster = userMedia.MediaItem != null ? userMedia.MediaItem.Poster : null,
            Year = userMedia.MediaItem != null ? userMedia.MediaItem.Year : null,
            WatchStatus = FormatWatchStatus(userMedia.WatchStatus),
            Rating = userMedia.Rating,
            Review = userMedia.Review,
            MediaType = userMedia.MediaItem != null ? userMedia.MediaItem.MediaType.ToString() : "Movie",
            Category = userMedia.MediaItem != null ? userMedia.MediaItem.GetCategory() : "Movie"
        };

        await AttachSeriesBreakdownsAsync(userMedia.UserId, new List<RankingItemDto> { result });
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
        _recommendationService.InvalidateModelCache();

        return NoContent();
    }
}
