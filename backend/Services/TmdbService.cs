using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using backend.Config;
using backend.DTOs;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Options;

namespace backend.Services;

public class TmdbService
{
    private const string MovieGenresCacheKey = "tmdb_movie_genres";
    private const string TvGenresCacheKey = "tmdb_tv_genres";
    private const int AnimationGenreId = 16;
    private const int StandardPageSize = 20;
    private static readonly TimeSpan GenresCacheDuration = TimeSpan.FromHours(12);
    private static readonly TimeSpan DiscoverPageCacheDuration = TimeSpan.FromMinutes(2);

    private static readonly HashSet<string> AllowedMovieSortBy = new(StringComparer.OrdinalIgnoreCase)
    {
        "popularity.desc", "popularity.asc",
        "vote_count.desc", "vote_count.asc",
        "vote_average.desc", "vote_average.asc",
        "primary_release_date.desc", "primary_release_date.asc"
    };

    private static readonly HashSet<string> AllowedTvSortBy = new(StringComparer.OrdinalIgnoreCase)
    {
        "popularity.desc", "popularity.asc",
        "vote_count.desc", "vote_count.asc",
        "vote_average.desc", "vote_average.asc",
        "first_air_date.desc", "first_air_date.asc"
    };

    private readonly HttpClient _httpClient;
    private readonly TmdbConfig _config;
    private readonly IMemoryCache _cache;

    public TmdbService(HttpClient httpClient, IOptions<TmdbConfig> config, IMemoryCache cache)
    {
        _httpClient = httpClient;
        _config = config.Value;
        _cache = cache;
        _httpClient.BaseAddress = new Uri(_config.BaseUrl);
        _httpClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", _config.BearerToken);
    }

    private static string SanitizeSortBy(string? sortBy, HashSet<string> allowed, string fallback = "vote_count.desc")
    {
        if (string.IsNullOrWhiteSpace(sortBy))
        {
            return fallback;
        }

        var trimmed = sortBy.Trim().ToLowerInvariant();
        return allowed.Contains(trimmed) ? trimmed : fallback;
    }

    private static string? SanitizeLanguage(string? language)
    {
        if (string.IsNullOrWhiteSpace(language))
        {
            return null;
        }

        var normalized = language.Trim().ToLowerInvariant();
        return normalized.Length == 2
            && char.IsAsciiLetterLower(normalized[0])
            && char.IsAsciiLetterLower(normalized[1])
            ? normalized
            : null;
    }

    private static List<int> ParseGenreIds(int? singleGenreId, string? genreIds, bool excludeAnimation)
    {
        var result = new List<int>();
        var seen = new HashSet<int>();

        void TryAdd(int id)
        {
            if (id <= 0) return;
            if (excludeAnimation && id == AnimationGenreId) return;
            if (seen.Add(id)) result.Add(id);
        }

        if (singleGenreId.HasValue)
        {
            TryAdd(singleGenreId.Value);
        }

        if (!string.IsNullOrWhiteSpace(genreIds))
        {
            foreach (var part in genreIds.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
            {
                if (int.TryParse(part, out var parsedId))
                {
                    TryAdd(parsedId);
                }
            }
        }

        return result;
    }

    private static int? ParseYear(string? dateString)
    {
        if (string.IsNullOrWhiteSpace(dateString) || dateString.Length < 4)
        {
            return null;
        }

        return int.TryParse(dateString[..4], out var year) ? year : null;
    }

    private async Task<T?> GetJsonOrNullAsync<T>(string url)
    {
        using var response = await _httpClient.GetAsync(url);
        if (response.StatusCode == HttpStatusCode.NotFound)
        {
            return default;
        }

        response.EnsureSuccessStatusCode();
        return await response.Content.ReadFromJsonAsync<T>();
    }

    public async Task<List<TmdbMovieDto>> GetPopularMoviesAsync()
    {
        var response = await GetJsonOrNullAsync<TmdbResponseDto>("movie/popular");
        return response?.Results ?? new List<TmdbMovieDto>();
    }

    public async Task<List<TmdbTvDto>> GetPopularTvShowsAsync()
    {
        var response = await GetJsonOrNullAsync<TmdbTvResponseDto>("tv/popular");
        return response?.Results ?? new List<TmdbTvDto>();
    }

    public async Task<List<TmdbMovieDto>> GetMovieRecommendationsAsync(int movieId)
    {
        if (movieId <= 0) return new List<TmdbMovieDto>();
        var cacheKey = $"tmdb_movie_recs:{movieId}";
        if (_cache.TryGetValue(cacheKey, out List<TmdbMovieDto>? cached) && cached != null)
        {
            return cached;
        }

        var response = await GetJsonOrNullAsync<TmdbResponseDto>($"movie/{movieId}/recommendations?page=1");
        var results = response?.Results ?? new List<TmdbMovieDto>();
        _cache.Set(cacheKey, results, TimeSpan.FromHours(6));
        return results;
    }

    public async Task<List<TmdbTvDto>> GetTvRecommendationsAsync(int tvId)
    {
        if (tvId <= 0) return new List<TmdbTvDto>();
        var cacheKey = $"tmdb_tv_recs:{tvId}";
        if (_cache.TryGetValue(cacheKey, out List<TmdbTvDto>? cached) && cached != null)
        {
            return cached;
        }

        var response = await GetJsonOrNullAsync<TmdbTvResponseDto>($"tv/{tvId}/recommendations?page=1");
        var results = response?.Results ?? new List<TmdbTvDto>();
        _cache.Set(cacheKey, results, TimeSpan.FromHours(6));
        return results;
    }

    private async Task<T?> GetCachedDiscoverPageAsync<T>(string url)
    {
        var cacheKey = $"tmdb_discover:{url}";
        if (_cache.TryGetValue(cacheKey, out T? cached) && cached != null)
        {
            return cached;
        }

        var result = await GetJsonOrNullAsync<T>(url);
        if (result != null)
        {
            _cache.Set(cacheKey, result, DiscoverPageCacheDuration);
        }

        return result;
    }

    private async Task<PagedResultDto<TItem>> FetchFilledDiscoverPageAsync<TResponse, TItem>(
        string baseUrlWithoutPage,
        int requestedPage,
        Func<TResponse, List<TItem>> getResults,
        Func<TResponse, int> getTotalPages,
        Func<TItem, int> getItemId,
        Func<TItem, bool> predicate)
    {
        var skipCount = (requestedPage - 1) * StandardPageSize;
        var neededCount = skipCount + StandardPageSize + 1;
        var collected = new List<TItem>();
        var seenIds = new HashSet<int>();

        var tmdbPage = 1;
        var maxTmdbPages = 500;
        var maxPagesToScan = Math.Min(500, requestedPage * 3 + 5);

        while (tmdbPage <= maxTmdbPages && tmdbPage <= maxPagesToScan && collected.Count < neededCount)
        {
            var pageUrl = $"{baseUrlWithoutPage}&page={tmdbPage}";
            var pageResponse = await GetCachedDiscoverPageAsync<TResponse>(pageUrl);
            if (pageResponse == null)
            {
                break;
            }

            maxTmdbPages = Math.Min(Math.Max(1, getTotalPages(pageResponse)), 500);
            var rawItems = getResults(pageResponse);
            if (rawItems.Count == 0)
            {
                break;
            }

            foreach (var item in rawItems)
            {
                if (predicate(item) && seenIds.Add(getItemId(item)))
                {
                    collected.Add(item);
                    if (collected.Count >= neededCount)
                    {
                        break;
                    }
                }
            }

            tmdbPage++;
        }

        var pageResults = collected.Skip(skipCount).Take(StandardPageSize).ToList();
        var hasMore = collected.Count > skipCount + StandardPageSize;

        return new PagedResultDto<TItem>
        {
            Page = requestedPage,
            TotalPages = hasMore ? requestedPage + 1 : requestedPage,
            TotalResults = hasMore ? (requestedPage + 1) * StandardPageSize : skipCount + pageResults.Count,
            Results = pageResults
        };
    }

    public async Task<PagedResultDto<TmdbMovieDto>> GetMoviesAsync(MovieFilterDto filter)
    {
        var page = Math.Clamp(filter.Page ?? 1, 1, 500);
        var sortBy = SanitizeSortBy(filter.SortBy, AllowedMovieSortBy);
        var originalLanguage = SanitizeLanguage(filter.OriginalLanguage);
        var selectedGenreIds = ParseGenreIds(filter.GenreId, filter.GenreIds, filter.ExcludeAnimation);
        var isSearch = !string.IsNullOrWhiteSpace(filter.Query);

        if (!isSearch && filter.ExcludeJapaneseAnimation)
        {
            var baseUrl = $"discover/movie?sort_by={sortBy}";
            if (filter.YearFrom.HasValue) baseUrl += $"&primary_release_date.gte={filter.YearFrom.Value}-01-01";
            if (filter.YearTo.HasValue) baseUrl += $"&primary_release_date.lte={filter.YearTo.Value}-12-31";
            if (!filter.YearFrom.HasValue && !filter.YearTo.HasValue && filter.Year is int movieYear)
            {
                baseUrl += $"&primary_release_year={movieYear}";
            }
            if (selectedGenreIds.Count > 0) baseUrl += $"&with_genres={string.Join(",", selectedGenreIds)}";
            if (filter.ExcludeAnimation) baseUrl += $"&without_genres={AnimationGenreId}";
            if (originalLanguage != null) baseUrl += $"&with_original_language={originalLanguage}";
            if (filter.MinVotes.HasValue && filter.MinVotes.Value > 0) baseUrl += $"&vote_count.gte={filter.MinVotes.Value}";

            return await FetchFilledDiscoverPageAsync<TmdbResponseDto, TmdbMovieDto>(
                baseUrl,
                page,
                r => r.Results ?? new List<TmdbMovieDto>(),
                r => r.TotalPages,
                m => m.Id,
                m => !(m.GenreIds.Contains(AnimationGenreId) &&
                       string.Equals(m.OriginalLanguage, "ja", StringComparison.OrdinalIgnoreCase)));
        }

        string url;

        if (isSearch)
        {
            url = $"search/movie?query={Uri.EscapeDataString(filter.Query!.Trim())}&page={page}";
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

            if (selectedGenreIds.Count > 0)
            {
                url += $"&with_genres={string.Join(",", selectedGenreIds)}";
            }

            if (filter.ExcludeAnimation)
            {
                url += $"&without_genres={AnimationGenreId}";
            }

            if (originalLanguage != null)
            {
                url += $"&with_original_language={originalLanguage}";
            }

            if (filter.MinVotes.HasValue && filter.MinVotes.Value > 0)
            {
                url += $"&vote_count.gte={filter.MinVotes.Value}";
            }
        }

        var response = await GetJsonOrNullAsync<TmdbResponseDto>(url);
        var results = response?.Results ?? new List<TmdbMovieDto>();

        if (isSearch)
        {
            results = ApplyMovieSearchFilters(results, filter, selectedGenreIds, originalLanguage, sortBy);
        }

        if (filter.ExcludeJapaneseAnimation)
        {
            results = results
                .Where(m => !(m.GenreIds.Contains(AnimationGenreId) &&
                              string.Equals(m.OriginalLanguage, "ja", StringComparison.OrdinalIgnoreCase)))
                .ToList();
        }

        return new PagedResultDto<TmdbMovieDto>
        {
            Page = response?.Page ?? page,
            TotalPages = Math.Min(response?.TotalPages ?? 1, 500),
            TotalResults = response?.TotalResults ?? results.Count,
            Results = results
        };
    }

    private static List<TmdbMovieDto> ApplyMovieSearchFilters(
        List<TmdbMovieDto> items,
        MovieFilterDto filter,
        List<int> selectedGenreIds,
        string? originalLanguage,
        string sortBy)
    {
        IEnumerable<TmdbMovieDto> query = items;

        if (selectedGenreIds.Count > 0)
        {
            query = query.Where(m => selectedGenreIds.All(id => m.GenreIds.Contains(id)));
        }

        if (filter.ExcludeAnimation)
        {
            query = query.Where(m => !m.GenreIds.Contains(AnimationGenreId));
        }

        if (originalLanguage != null)
        {
            query = query.Where(m => string.Equals(m.OriginalLanguage, originalLanguage, StringComparison.OrdinalIgnoreCase));
        }

        if (filter.YearFrom.HasValue)
        {
            query = query.Where(m => ParseYear(m.ReleaseDate) is int y && y >= filter.YearFrom.Value);
        }

        if (filter.YearTo.HasValue)
        {
            query = query.Where(m => ParseYear(m.ReleaseDate) is int y && y <= filter.YearTo.Value);
        }

        query = sortBy switch
        {
            "popularity.desc" => query.OrderByDescending(m => m.Popularity),
            "popularity.asc" => query.OrderBy(m => m.Popularity),
            "vote_count.asc" => query.OrderBy(m => m.VoteCount),
            "vote_average.desc" => query.OrderByDescending(m => m.VoteAverage).ThenByDescending(m => m.VoteCount),
            "vote_average.asc" => query.OrderBy(m => m.VoteAverage),
            "primary_release_date.desc" => query.OrderByDescending(m => m.ReleaseDate),
            "primary_release_date.asc" => query.OrderBy(m => m.ReleaseDate),
            _ => query.OrderByDescending(m => m.VoteCount)
        };

        return query.ToList();
    }

    public async Task<TmdbMovieDetailsDto?> GetMovieDetailsAsync(int movieId)
    {
        if (movieId <= 0)
        {
            return null;
        }

        return await GetJsonOrNullAsync<TmdbMovieDetailsDto>($"movie/{movieId}?append_to_response=credits");
    }

    public async Task<TmdbMovieDetailsDto?> GetMovieBasicDetailsAsync(int movieId)
    {
        if (movieId <= 0)
        {
            return null;
        }

        return await GetJsonOrNullAsync<TmdbMovieDetailsDto>($"movie/{movieId}");
    }

    public async Task<PagedResultDto<TmdbTvDto>> GetTvShowsAsync(SeriesFilterDto filter)
    {
        var page = Math.Clamp(filter.Page ?? 1, 1, 500);
        var sortBy = SanitizeSortBy(filter.SortBy, AllowedTvSortBy);
        var originalLanguage = SanitizeLanguage(filter.OriginalLanguage);
        var selectedGenreIds = ParseGenreIds(filter.GenreId, filter.GenreIds, filter.ExcludeAnimation);
        var isSearch = !string.IsNullOrWhiteSpace(filter.Query);

        if (!isSearch && filter.ExcludeJapaneseAnimation)
        {
            var baseUrl = $"discover/tv?sort_by={sortBy}";
            if (filter.YearFrom.HasValue) baseUrl += $"&first_air_date.gte={filter.YearFrom.Value}-01-01";
            if (filter.YearTo.HasValue) baseUrl += $"&first_air_date.lte={filter.YearTo.Value}-12-31";
            if (!filter.YearFrom.HasValue && !filter.YearTo.HasValue && filter.Year is int tvYear)
            {
                baseUrl += $"&first_air_date_year={tvYear}";
            }
            if (selectedGenreIds.Count > 0) baseUrl += $"&with_genres={string.Join(",", selectedGenreIds)}";
            if (filter.ExcludeAnimation) baseUrl += $"&without_genres={AnimationGenreId}";
            if (originalLanguage != null) baseUrl += $"&with_original_language={originalLanguage}";
            if (filter.MinVotes.HasValue && filter.MinVotes.Value > 0) baseUrl += $"&vote_count.gte={filter.MinVotes.Value}";

            return await FetchFilledDiscoverPageAsync<TmdbTvResponseDto, TmdbTvDto>(
                baseUrl,
                page,
                r => r.Results ?? new List<TmdbTvDto>(),
                r => r.TotalPages,
                s => s.Id,
                s => !(s.GenreIds.Contains(AnimationGenreId) &&
                       string.Equals(s.OriginalLanguage, "ja", StringComparison.OrdinalIgnoreCase)));
        }

        string url;

        if (isSearch)
        {
            url = $"search/tv?query={Uri.EscapeDataString(filter.Query!.Trim())}&page={page}";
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

            if (selectedGenreIds.Count > 0)
            {
                url += $"&with_genres={string.Join(",", selectedGenreIds)}";
            }

            if (filter.ExcludeAnimation)
            {
                url += $"&without_genres={AnimationGenreId}";
            }

            if (originalLanguage != null)
            {
                url += $"&with_original_language={originalLanguage}";
            }

            if (filter.MinVotes.HasValue && filter.MinVotes.Value > 0)
            {
                url += $"&vote_count.gte={filter.MinVotes.Value}";
            }
        }

        var response = await GetJsonOrNullAsync<TmdbTvResponseDto>(url);
        var results = response?.Results ?? new List<TmdbTvDto>();

        if (isSearch)
        {
            results = ApplyTvSearchFilters(results, filter, selectedGenreIds, originalLanguage, sortBy);
        }

        if (filter.ExcludeJapaneseAnimation)
        {
            results = results
                .Where(s => !(s.GenreIds.Contains(AnimationGenreId) &&
                              string.Equals(s.OriginalLanguage, "ja", StringComparison.OrdinalIgnoreCase)))
                .ToList();
        }

        return new PagedResultDto<TmdbTvDto>
        {
            Page = response?.Page ?? page,
            TotalPages = Math.Min(response?.TotalPages ?? 1, 500),
            TotalResults = response?.TotalResults ?? results.Count,
            Results = results
        };
    }

    private static List<TmdbTvDto> ApplyTvSearchFilters(
        List<TmdbTvDto> items,
        SeriesFilterDto filter,
        List<int> selectedGenreIds,
        string? originalLanguage,
        string sortBy)
    {
        IEnumerable<TmdbTvDto> query = items;

        if (selectedGenreIds.Count > 0)
        {
            query = query.Where(s => selectedGenreIds.All(id => s.GenreIds.Contains(id)));
        }

        if (filter.ExcludeAnimation)
        {
            query = query.Where(s => !s.GenreIds.Contains(AnimationGenreId));
        }

        if (originalLanguage != null)
        {
            query = query.Where(s => string.Equals(s.OriginalLanguage, originalLanguage, StringComparison.OrdinalIgnoreCase));
        }

        if (filter.YearFrom.HasValue)
        {
            query = query.Where(s => ParseYear(s.FirstAirDate) is int y && y >= filter.YearFrom.Value);
        }

        if (filter.YearTo.HasValue)
        {
            query = query.Where(s => ParseYear(s.FirstAirDate) is int y && y <= filter.YearTo.Value);
        }

        query = sortBy switch
        {
            "popularity.desc" => query.OrderByDescending(s => s.Popularity),
            "popularity.asc" => query.OrderBy(s => s.Popularity),
            "vote_count.asc" => query.OrderBy(s => s.VoteCount),
            "vote_average.desc" => query.OrderByDescending(s => s.VoteAverage).ThenByDescending(s => s.VoteCount),
            "vote_average.asc" => query.OrderBy(s => s.VoteAverage),
            "first_air_date.desc" => query.OrderByDescending(s => s.FirstAirDate),
            "first_air_date.asc" => query.OrderBy(s => s.FirstAirDate),
            _ => query.OrderByDescending(s => s.VoteCount)
        };

        return query.ToList();
    }

    public async Task<TmdbTvDetailsDto?> GetTvShowDetailsAsync(int tvId)
    {
        if (tvId <= 0)
        {
            return null;
        }

        return await GetJsonOrNullAsync<TmdbTvDetailsDto>($"tv/{tvId}?append_to_response=credits");
    }

    public async Task<TmdbTvDetailsDto?> GetTvShowBasicDetailsAsync(int tvId)
    {
        if (tvId <= 0)
        {
            return null;
        }

        return await GetJsonOrNullAsync<TmdbTvDetailsDto>($"tv/{tvId}");
    }

    public async Task<TmdbSeasonDetailsDto?> GetSeasonDetailsAsync(int tvId, int seasonNumber)
    {
        if (tvId <= 0 || seasonNumber < 0)
        {
            return null;
        }

        return await GetJsonOrNullAsync<TmdbSeasonDetailsDto>($"tv/{tvId}/season/{seasonNumber}");
    }

    public async Task<List<GenreDto>> GetMovieGenresAsync()
    {
        if (_cache.TryGetValue(MovieGenresCacheKey, out List<GenreDto>? cached) && cached != null)
        {
            return cached;
        }

        var response = await GetJsonOrNullAsync<TmdbGenreResponseDto>("genre/movie/list");
        var list = BuildGenreList(response);

        if (list.Count > 1)
        {
            _cache.Set(MovieGenresCacheKey, list, GenresCacheDuration);
        }

        return list;
    }

    public async Task<List<GenreDto>> GetTvGenresAsync()
    {
        if (_cache.TryGetValue(TvGenresCacheKey, out List<GenreDto>? cached) && cached != null)
        {
            return cached;
        }

        var response = await GetJsonOrNullAsync<TmdbGenreResponseDto>("genre/tv/list");
        var list = BuildGenreList(response);

        if (list.Count > 1)
        {
            _cache.Set(TvGenresCacheKey, list, GenresCacheDuration);
        }

        return list;
    }

    private static List<GenreDto> BuildGenreList(TmdbGenreResponseDto? response)
    {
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
