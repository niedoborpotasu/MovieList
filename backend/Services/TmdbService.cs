namespace backend.Services;
using backend.Config;
using Microsoft.Extensions.Options;
using System.Net.Http.Headers;
using backend.DTOs;
using System.Net.Http.Json;

public class TmdbService
{
    private readonly HttpClient _httpClient;
    private readonly TmdbConfig _config;

    public TmdbService(HttpClient httpClient, IOptions<TmdbConfig> config)
    {
        _httpClient = httpClient;
        _config = config.Value;
        _httpClient.BaseAddress = new Uri(_config.BaseUrl);
        _httpClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer",
        _config.BearerToken);
    }

    async public Task<List<TmdbMovieDto>> GetPopularMoviesAsync()
    {
        var response = await _httpClient.GetFromJsonAsync<TmdbResponseDto>("movie/popular");
        return response?.Results ?? new List<TmdbMovieDto>();
    }

    public async Task<List<TmdbMovieDto>> GetMoviesAsync(MovieFilterDto filter)
    {
        var page = filter.Page ?? 1;
        string url;
    
        if (!string.IsNullOrWhiteSpace(filter.Query))
        {
            url = $"search/movie?query={Uri.EscapeDataString(filter.Query)}&page={page}";
            if (filter.YearFrom.HasValue && filter.YearTo.HasValue && filter.YearFrom == filter.YearTo)
            {
                url += $"&primary_release_year={filter.YearFrom.Value}";
            }
            else if (filter.Year.HasValue)
            {
                url += $"&primary_release_year={filter.Year.Value}";
            }
        }
        else
        {
            var sortBy = string.IsNullOrWhiteSpace(filter.SortBy) ? "vote_count.desc" : filter.SortBy;
            url = $"discover/movie?page={page}&sort_by={sortBy}";
    
            if (filter.YearFrom.HasValue)
            {
                url += $"&primary_release_date.gte={filter.YearFrom.Value}-01-01";
            }
    
            if (filter.YearTo.HasValue)
            {
                url += $"&primary_release_date.lte={filter.YearTo.Value}-12-31";
            }

            if (!filter.YearFrom.HasValue && !filter.YearTo.HasValue && filter.Year is int movieYear)
            {
                url += $"&primary_release_year={movieYear}";
            }
    
            if (filter.GenreId.HasValue)
            {
                url += $"&with_genres={filter.GenreId.Value}";
            }

            if (!string.IsNullOrWhiteSpace(filter.OriginalLanguage))
            {
                url += $"&with_original_language={filter.OriginalLanguage}";
            }

            if (filter.MinVotes.HasValue)
            {
                url += $"&vote_count.gte={filter.MinVotes.Value}";
            }
        }
        var response = await _httpClient.GetFromJsonAsync<TmdbResponseDto>(url);
        return response?.Results ?? new List<TmdbMovieDto>();
    }

    public async Task<TmdbMovieDetailsDto?> GetMovieDetailsAsync(int movieId)
    {
        var response = await _httpClient.GetFromJsonAsync<TmdbMovieDetailsDto>($"movie/{movieId}?append_to_response=credits");
        return response;
    }

    public async Task<List<TmdbTvDto>> GetTvShowsAsync(SeriesFilterDto filter)
    {
        var page = filter.Page ?? 1;
        string url;

        if (!string.IsNullOrWhiteSpace(filter.Query))
        {
            url = $"search/tv?query={Uri.EscapeDataString(filter.Query)}&page={page}";
            if (filter.YearFrom.HasValue && filter.YearTo.HasValue && filter.YearFrom == filter.YearTo)
            {
                url += $"&first_air_date_year={filter.YearFrom.Value}";
            }
            else if (filter.Year.HasValue)
            {
                url += $"&first_air_date_year={filter.Year.Value}";
            }
        }
        else
        {
            var sortBy = string.IsNullOrWhiteSpace(filter.SortBy) ? "vote_count.desc" : filter.SortBy;
            url = $"discover/tv?page={page}&sort_by={sortBy}";

            if (filter.YearFrom.HasValue)
            {
                url += $"&first_air_date.gte={filter.YearFrom.Value}-01-01";
            }

            if (filter.YearTo.HasValue)
            {
                url += $"&first_air_date.lte={filter.YearTo.Value}-12-31";
            }

            if (!filter.YearFrom.HasValue && !filter.YearTo.HasValue && filter.Year is int tvYear)
            {
                url += $"&first_air_date_year={tvYear}";
            }

            if (filter.GenreId.HasValue)
            {
                url += $"&with_genres={filter.GenreId.Value}";
            }

            if (!string.IsNullOrWhiteSpace(filter.OriginalLanguage))
            {
                url += $"&with_original_language={filter.OriginalLanguage}";
            }

            if (filter.MinVotes.HasValue)
            {
                url += $"&vote_count.gte={filter.MinVotes.Value}";
            }
        }
        var response = await _httpClient.GetFromJsonAsync<TmdbTvResponseDto>(url);
        return response?.Results ?? new List<TmdbTvDto>();
    }

    public async Task<TmdbTvDetailsDto?> GetTvShowDetailsAsync(int tvId)
    {
        var response = await _httpClient.GetFromJsonAsync<TmdbTvDetailsDto>($"tv/{tvId}?append_to_response=credits");
        return response;
    }

    public async Task<TmdbSeasonDetailsDto?> GetSeasonDetailsAsync(int tvId, int seasonNumber)
    {
        var response = await _httpClient.GetFromJsonAsync<TmdbSeasonDetailsDto>($"tv/{tvId}/season/{seasonNumber}");
        return response;
    }

    public async Task<List<GenreDto>> GetMovieGenresAsync()
    {
        var response = await _httpClient.GetFromJsonAsync<TmdbGenreResponseDto>("genre/movie/list");
        var list = new List<GenreDto>();
        if (response?.Genres != null)
        {
            foreach (var g in response.Genres)
            {
                list.Add(new GenreDto { Id = g.Id.ToString(), Name = g.Name });
                if (g.Name.Equals("Animation", StringComparison.OrdinalIgnoreCase))
                {
                    list.Add(new GenreDto { Id = "anime", Name = "Anime" });
                }
            }
        }
        if (list.All(x => x.Id != "anime"))
        {
            list.Insert(0, new GenreDto { Id = "anime", Name = "Anime" });
        }
        return list;
    }

    public async Task<List<GenreDto>> GetTvGenresAsync()
    {
        var response = await _httpClient.GetFromJsonAsync<TmdbGenreResponseDto>("genre/tv/list");
        var list = new List<GenreDto>();
        if (response?.Genres != null)
        {
            foreach (var g in response.Genres)
            {
                list.Add(new GenreDto { Id = g.Id.ToString(), Name = g.Name });
                if (g.Name.Equals("Animation", StringComparison.OrdinalIgnoreCase))
                {
                    list.Add(new GenreDto { Id = "anime", Name = "Anime" });
                }
            }
        }
        if (list.All(x => x.Id != "anime"))
        {
            list.Insert(0, new GenreDto { Id = "anime", Name = "Anime" });
        }
        return list;
    }
}
