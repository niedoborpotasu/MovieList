namespace backend.Controllers;

using Microsoft.AspNetCore.Mvc;
using backend.Services;
using backend.DTOs;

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
        var series = await _tmdbService.GetTvShowsAsync(filter);
        return Ok(series);
    }

    [HttpGet("{id}")]
    public async Task<IActionResult> GetSeriesById(int id)
    {
        var show = await _tmdbService.GetTvShowDetailsAsync(id);
        if (show == null)
        {
            return NotFound();
        }
        return Ok(show);
    }

    [HttpGet("{id}/season/{seasonNumber}")]
    public async Task<IActionResult> GetSeasonDetails(int id, int seasonNumber)
    {
        var season = await _tmdbService.GetSeasonDetailsAsync(id, seasonNumber);
        if (season == null)
        {
            return NotFound();
        }
        return Ok(season);
    }

    [HttpGet("genres")]
    public async Task<IActionResult> GetGenres()
    {
        var genres = await _tmdbService.GetTvGenresAsync();
        return Ok(genres);
    }
}
