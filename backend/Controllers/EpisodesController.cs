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
public class EpisodesController : ControllerBase
{
    private readonly AppDbContext _context;

    public EpisodesController(AppDbContext context)
    {
        _context = context;
    }

    private bool TryGetCurrentUserId(out int userId)
    {
        var userIdClaim = User.FindFirstValue(ClaimTypes.NameIdentifier);
        return int.TryParse(userIdClaim, out userId);
    }

    private static string? ValidateRating(double? rating)
    {
        if (!rating.HasValue) return null;
        if (double.IsNaN(rating.Value) || double.IsInfinity(rating.Value) || rating.Value < 1 || rating.Value > 10)
        {
            return "Rating must be between 1 and 10.";
        }
        return null;
    }

    [HttpGet("{seriesTmdbId}")]
    public async Task<ActionResult<IEnumerable<EpisodeRatingDto>>> GetSeriesEpisodes(int seriesTmdbId)
    {
        if (!TryGetCurrentUserId(out var currentUserId))
        {
            return Unauthorized();
        }

        if (seriesTmdbId <= 0)
        {
            return BadRequest("Invalid series ID.");
        }

        var items = await _context.UserEpisodeRatings
            .Where(e => e.UserId == currentUserId && e.SeriesTmdbId == seriesTmdbId)
            .OrderBy(e => e.SeasonNumber)
            .ThenBy(e => e.EpisodeNumber)
            .Select(e => new EpisodeRatingDto
            {
                SeasonNumber = e.SeasonNumber,
                EpisodeNumber = e.EpisodeNumber,
                IsWatched = e.IsWatched,
                Rating = e.Rating,
                UpdatedAt = e.UpdatedAt
            })
            .ToListAsync();

        return Ok(items);
    }

    [HttpGet("{seriesTmdbId}/progress")]
    public async Task<ActionResult<SeriesProgressDto>> GetSeriesProgress(int seriesTmdbId)
    {
        if (!TryGetCurrentUserId(out var currentUserId))
        {
            return Unauthorized();
        }

        if (seriesTmdbId <= 0)
        {
            return BadRequest("Invalid series ID.");
        }

        var seasons = await _context.UserSeasonRatings
            .Where(s => s.UserId == currentUserId && s.SeriesTmdbId == seriesTmdbId)
            .OrderBy(s => s.SeasonNumber)
            .Select(s => new SeasonRatingDto
            {
                SeasonNumber = s.SeasonNumber,
                Rating = s.Rating,
                UpdatedAt = s.UpdatedAt
            })
            .ToListAsync();

        var episodes = await _context.UserEpisodeRatings
            .Where(e => e.UserId == currentUserId && e.SeriesTmdbId == seriesTmdbId)
            .OrderBy(e => e.SeasonNumber)
            .ThenBy(e => e.EpisodeNumber)
            .Select(e => new EpisodeRatingDto
            {
                SeasonNumber = e.SeasonNumber,
                EpisodeNumber = e.EpisodeNumber,
                IsWatched = e.IsWatched,
                Rating = e.Rating,
                UpdatedAt = e.UpdatedAt
            })
            .ToListAsync();

        return Ok(new SeriesProgressDto
        {
            Seasons = seasons,
            Episodes = episodes
        });
    }

    [HttpPut("{seriesTmdbId}/season")]
    public async Task<ActionResult<SeasonRatingDto>> UpsertSeasonRating(
        int seriesTmdbId,
        [FromBody] UpsertSeasonRatingDto dto)
    {
        if (!TryGetCurrentUserId(out var currentUserId))
        {
            return Unauthorized();
        }

        if (seriesTmdbId <= 0)
        {
            return BadRequest("Invalid series ID.");
        }

        if (dto.SeasonNumber < 0)
        {
            return BadRequest("Invalid season number.");
        }

        var ratingError = ValidateRating(dto.Rating);
        if (ratingError != null)
        {
            return BadRequest(ratingError);
        }

        var existing = await _context.UserSeasonRatings.FirstOrDefaultAsync(s =>
            s.UserId == currentUserId &&
            s.SeriesTmdbId == seriesTmdbId &&
            s.SeasonNumber == dto.SeasonNumber);

        if (!dto.Rating.HasValue)
        {
            if (existing != null)
            {
                _context.UserSeasonRatings.Remove(existing);
                await _context.SaveChangesAsync();
            }

            return Ok(new SeasonRatingDto
            {
                SeasonNumber = dto.SeasonNumber,
                Rating = null,
                UpdatedAt = DateTime.UtcNow
            });
        }

        var normalizedRating = Math.Round(dto.Rating.Value, 1);

        if (existing == null)
        {
            existing = new UserSeasonRating
            {
                UserId = currentUserId,
                SeriesTmdbId = seriesTmdbId,
                SeasonNumber = dto.SeasonNumber,
                Rating = normalizedRating,
                UpdatedAt = DateTime.UtcNow
            };
            _context.UserSeasonRatings.Add(existing);
        }
        else
        {
            existing.Rating = normalizedRating;
            existing.UpdatedAt = DateTime.UtcNow;
        }

        try
        {
            await _context.SaveChangesAsync();
        }
        catch (DbUpdateException)
        {
            return Conflict("Could not save season rating due to a concurrent update.");
        }

        return Ok(new SeasonRatingDto
        {
            SeasonNumber = existing.SeasonNumber,
            Rating = existing.Rating,
            UpdatedAt = existing.UpdatedAt
        });
    }

    [HttpPut("{seriesTmdbId}")]
    public async Task<ActionResult<EpisodeRatingDto>> UpsertEpisodeRating(
        int seriesTmdbId,
        [FromBody] UpsertEpisodeRatingDto dto)
    {
        if (!TryGetCurrentUserId(out var currentUserId))
        {
            return Unauthorized();
        }

        if (seriesTmdbId <= 0)
        {
            return BadRequest("Invalid series ID.");
        }

        if (dto.SeasonNumber < 0 || dto.EpisodeNumber < 1)
        {
            return BadRequest("Invalid season or episode number.");
        }

        var ratingError = ValidateRating(dto.Rating);
        if (ratingError != null)
        {
            return BadRequest(ratingError);
        }

        var normalizedRating = dto.Rating.HasValue ? Math.Round(dto.Rating.Value, 1) : (double?)null;
        var isWatched = dto.IsWatched || normalizedRating.HasValue;

        var existing = await _context.UserEpisodeRatings.FirstOrDefaultAsync(e =>
            e.UserId == currentUserId &&
            e.SeriesTmdbId == seriesTmdbId &&
            e.SeasonNumber == dto.SeasonNumber &&
            e.EpisodeNumber == dto.EpisodeNumber);

        if (!isWatched && !normalizedRating.HasValue)
        {
            if (existing != null)
            {
                _context.UserEpisodeRatings.Remove(existing);
                await _context.SaveChangesAsync();
            }

            return Ok(new EpisodeRatingDto
            {
                SeasonNumber = dto.SeasonNumber,
                EpisodeNumber = dto.EpisodeNumber,
                IsWatched = false,
                Rating = null,
                UpdatedAt = DateTime.UtcNow
            });
        }

        if (existing == null)
        {
            existing = new UserEpisodeRating
            {
                UserId = currentUserId,
                SeriesTmdbId = seriesTmdbId,
                SeasonNumber = dto.SeasonNumber,
                EpisodeNumber = dto.EpisodeNumber,
                IsWatched = isWatched,
                Rating = normalizedRating,
                UpdatedAt = DateTime.UtcNow
            };
            _context.UserEpisodeRatings.Add(existing);
        }
        else
        {
            existing.IsWatched = isWatched;
            existing.Rating = normalizedRating;
            existing.UpdatedAt = DateTime.UtcNow;
        }

        try
        {
            await _context.SaveChangesAsync();
        }
        catch (DbUpdateException)
        {
            return Conflict("Could not save episode rating due to a concurrent update.");
        }

        return Ok(new EpisodeRatingDto
        {
            SeasonNumber = existing.SeasonNumber,
            EpisodeNumber = existing.EpisodeNumber,
            IsWatched = existing.IsWatched,
            Rating = existing.Rating,
            UpdatedAt = existing.UpdatedAt
        });
    }
}
