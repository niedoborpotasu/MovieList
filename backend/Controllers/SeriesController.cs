using backend.DTOs;
using backend.Services;
using Microsoft.AspNetCore.Mvc;

namespace backend.Controllers;

[ApiController]
[Route("api/[controller]")]
public class SeriesController : ControllerBase
{
    private readonly TmdbService _tmdbService;

    public SeriesController(TmdbService tmdbService)
    {
        _tmdbService = tmdbService;
    }

    [HttpGet]
    public async Task<IActionResult> GetSeries([FromQuery] SeriesFilterDto filter)
    {
        try
        {
            var series = await _tmdbService.GetTvShowsAsync(filter);
            return Ok(series);
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
        {
            return StatusCode(502, "Failed to fetch series from TMDB.");
        }
    }

    [HttpGet("{id}")]
    public async Task<IActionResult> GetSeriesById(int id)
    {
        try
        {
            var show = await _tmdbService.GetTvShowDetailsAsync(id);
            if (show == null)
            {
                return NotFound("Series not found.");
            }
            return Ok(show);
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
        {
            return StatusCode(502, "Failed to fetch series details from TMDB.");
        }
    }

    [HttpGet("{id}/season/{seasonNumber}")]
    public async Task<IActionResult> GetSeasonDetails(int id, int seasonNumber)
    {
        try
        {
            var season = await _tmdbService.GetSeasonDetailsAsync(id, seasonNumber);
            if (season == null)
            {
                return NotFound("Season not found.");
            }
            return Ok(season);
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
        {
            return StatusCode(502, "Failed to fetch season details from TMDB.");
        }
    }

    [HttpGet("genres")]
    public async Task<IActionResult> GetGenres()
    {
        try
        {
            var genres = await _tmdbService.GetTvGenresAsync();
            return Ok(genres);
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
        {
            return StatusCode(502, "Failed to fetch series genres from TMDB.");
        }
    }
}
