using backend.Data;
using backend.DTOs;
using backend.Models;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.ML;
using Microsoft.ML.Trainers;

namespace backend.Services;

public class RecommendationService
{
    private const int MinUsersForMl = 2;
    private const int MinRatingsForMl = 5;
    private const int DefaultPageSize = 10;
    private const int MaxPoolSize = 40;
    private static readonly TimeSpan ModelCacheDuration = TimeSpan.FromMinutes(10);
    private static readonly TimeSpan UserPoolCacheDuration = TimeSpan.FromMinutes(3);
    private static readonly object TrainingLock = new();
    private static long _cacheVersion;

    private readonly AppDbContext _context;
    private readonly TmdbService _tmdbService;
    private readonly IMemoryCache _cache;

    public RecommendationService(AppDbContext context, TmdbService tmdbService, IMemoryCache cache)
    {
        _context = context;
        _tmdbService = tmdbService;
        _cache = cache;
    }

    private static string CurrentModelCacheKey => $"ml_matrix_factorization_model:{Volatile.Read(ref _cacheVersion)}";

    public void InvalidateModelCache()
    {
        Interlocked.Increment(ref _cacheVersion);
    }

    private sealed class RatingEntry
    {
        public int UserId { get; set; }
        public int MediaItemId { get; set; }
        public float Label { get; set; }
    }

    private sealed class RatingPrediction
    {
        public float Score { get; set; }
    }

    private sealed record CachedMlModel(
        MLContext Context,
        ITransformer Model,
        HashSet<int> KnownUserIds,
        HashSet<int> KnownMediaItemIds,
        int TotalRatings,
        int TotalUsers);

    private static int? ParseYear(string? dateString)
    {
        if (string.IsNullOrWhiteSpace(dateString) || dateString.Length < 4)
        {
            return null;
        }

        return int.TryParse(dateString[..4], out var year) ? year : null;
    }

    private static (string Tier, string Reason) ResolveMlMatchTier(double predictedRating)
    {
        if (predictedRating >= 9.0) return ("top", "ML • Top Match");
        if (predictedRating >= 8.0) return ("great", "ML • Great Match");
        if (predictedRating >= 7.0) return ("good", "ML • Good Match");
        return ("mild", "ML • Worth a Look");
    }

    private static string ResolveCategory(MediaType mediaType, List<int>? genreIds, string? originalLanguage)
    {
        var isAnimation = genreIds != null && genreIds.Contains(16);
        var isJapanese = string.Equals(originalLanguage, "ja", StringComparison.OrdinalIgnoreCase);

        if (isAnimation && isJapanese) return "Anime";
        if (isAnimation) return mediaType == MediaType.Series ? "Animated Series" : "Animated Movie";
        return mediaType == MediaType.Series ? "Series" : "Movie";
    }

    private CachedMlModel? GetOrTrainModel(List<RatingEntry> ratings)
    {
        var modelCacheKey = CurrentModelCacheKey;
        if (_cache.TryGetValue(modelCacheKey, out CachedMlModel? cached) && cached != null)
        {
            return cached;
        }

        var distinctUsers = ratings.Select(r => r.UserId).ToHashSet();
        var distinctMedia = ratings.Select(r => r.MediaItemId).ToHashSet();

        if (distinctUsers.Count < MinUsersForMl || ratings.Count < MinRatingsForMl || distinctMedia.Count < 2)
        {
            return null;
        }

        lock (TrainingLock)
        {
            modelCacheKey = CurrentModelCacheKey;
            if (_cache.TryGetValue(modelCacheKey, out cached) && cached != null)
            {
                return cached;
            }

            var mlContext = new MLContext(seed: 42);
            var trainingDataView = mlContext.Data.LoadFromEnumerable(ratings);

            var options = new MatrixFactorizationTrainer.Options
            {
                MatrixColumnIndexColumnName = "UserIdEncoded",
                MatrixRowIndexColumnName = "MediaItemIdEncoded",
                LabelColumnName = nameof(RatingEntry.Label),
                NumberOfIterations = 25,
                ApproximationRank = Math.Clamp(distinctMedia.Count / 2, 4, 12),
                Quiet = true
            };

            var pipeline = mlContext.Transforms.Conversion.MapValueToKey(
                    outputColumnName: "UserIdEncoded",
                    inputColumnName: nameof(RatingEntry.UserId))
                .Append(mlContext.Transforms.Conversion.MapValueToKey(
                    outputColumnName: "MediaItemIdEncoded",
                    inputColumnName: nameof(RatingEntry.MediaItemId)))
                .Append(mlContext.Recommendation().Trainers.MatrixFactorization(options));

            var trainedModel = pipeline.Fit(trainingDataView);

            var entry = new CachedMlModel(
                mlContext,
                trainedModel,
                distinctUsers,
                distinctMedia,
                ratings.Count,
                distinctUsers.Count);

            _cache.Set(modelCacheKey, entry, ModelCacheDuration);
            return entry;
        }
    }

    public async Task<RecommendationResponseDto> GetRecommendationsForUserAsync(
        int userId,
        int page = 1,
        int pageSize = DefaultPageSize,
        bool forceRefresh = false)
    {
        page = Math.Max(1, page);
        pageSize = Math.Clamp(pageSize, 1, 20);

        var poolCacheKey = $"ml_user_rec_pool:{Volatile.Read(ref _cacheVersion)}:{userId}";
        if (forceRefresh)
        {
            _cache.Remove(poolCacheKey);
        }

        if (!_cache.TryGetValue(poolCacheKey, out RecommendationResponseDto? fullPool) || fullPool == null)
        {
            fullPool = await BuildRecommendationPoolAsync(userId, MaxPoolSize);
            _cache.Set(poolCacheKey, fullPool, UserPoolCacheDuration);
        }

        var totalItems = fullPool.Items.Count;
        var totalPages = Math.Max(1, (int)Math.Ceiling(totalItems / (double)pageSize));
        var pageItems = fullPool.Items
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .ToList();

        return new RecommendationResponseDto
        {
            Mode = fullPool.Mode,
            ModeLabel = fullPool.ModeLabel,
            Hint = fullPool.Hint,
            TotalRatingsInModel = fullPool.TotalRatingsInModel,
            UsersInModel = fullPool.UsersInModel,
            Page = page,
            TotalPages = totalPages,
            HasMore = page < totalPages,
            Items = pageItems
        };
    }

    private async Task<RecommendationResponseDto> BuildRecommendationPoolAsync(int userId, int limit)
    {

        var activeUserIds = await _context.Users
            .AsNoTracking()
            .Where(u => u.IsActive)
            .Select(u => u.Id)
            .ToListAsync();
        var activeUserSet = activeUserIds.ToHashSet();

        var allUserItems = await _context.UserMediaItems
            .AsNoTracking()
            .Include(u => u.MediaItem)
            .Where(u => activeUserSet.Contains(u.UserId) && u.MediaItem != null)
            .ToListAsync();

        var myItems = allUserItems.Where(u => u.UserId == userId).ToList();
        var myRatedItems = myItems.Where(u => u.Rating.HasValue).ToList();

        var seenMediaIds = myItems.Select(u => u.MediaItemId).ToHashSet();
        var seenTmdbKeys = myItems
            .Where(u => u.MediaItem?.TmdbId != null)
            .Select(u => (u.MediaItem!.TmdbId!.Value, u.MediaItem.MediaType))
            .ToHashSet();

        var trainingRatings = allUserItems
            .Where(u => u.Rating.HasValue)
            .Select(u => new RatingEntry
            {
                UserId = u.UserId,
                MediaItemId = u.MediaItemId,
                Label = (float)u.Rating!.Value
            })
            .ToList();

        var totalUsersWithRatings = trainingRatings.Select(r => r.UserId).Distinct().Count();
        var recommendations = new List<RecommendationItemDto>();
        var mlCount = 0;
        var tmdbCount = 0;

        // Tier 1: Collaborative Filtering via ML.NET Matrix Factorization
        if (myRatedItems.Count > 0)
        {
            var trained = GetOrTrainModel(trainingRatings);
            if (trained != null && trained.KnownUserIds.Contains(userId))
            {
                var candidateMedia = allUserItems
                    .Where(u => u.Rating.HasValue && u.UserId != userId && !seenMediaIds.Contains(u.MediaItemId))
                    .Select(u => u.MediaItem!)
                    .Where(m => m.TmdbId.HasValue && !seenTmdbKeys.Contains((m.TmdbId.Value, m.MediaType)))
                    .GroupBy(m => m.Id)
                    .Select(g => g.First())
                    .ToList();

                if (candidateMedia.Count > 0)
                {
                    using var predictionEngine = trained.Context.Model
                        .CreatePredictionEngine<RatingEntry, RatingPrediction>(trained.Model);

                    var scored = new List<(MediaItem Media, double Predicted)>();
                    foreach (var media in candidateMedia)
                    {
                        if (!trained.KnownMediaItemIds.Contains(media.Id))
                        {
                            continue;
                        }

                        var pred = predictionEngine.Predict(new RatingEntry
                        {
                            UserId = userId,
                            MediaItemId = media.Id
                        });

                        if (float.IsNaN(pred.Score) || float.IsInfinity(pred.Score))
                        {
                            continue;
                        }

                        var clamped = Math.Clamp(Math.Round(pred.Score, 1), 1.0, 10.0);
                        if (clamped >= 6.0)
                        {
                            scored.Add((media, clamped));
                        }
                    }

                    foreach (var pick in scored.OrderByDescending(s => s.Predicted).Take(limit))
                    {
                        var key = (pick.Media.TmdbId!.Value, pick.Media.MediaType);
                        if (!seenTmdbKeys.Add(key)) continue;

                        var (matchTier, reason) = ResolveMlMatchTier(pick.Predicted);

                        recommendations.Add(new RecommendationItemDto
                        {
                            TmdbId = pick.Media.TmdbId.Value,
                            Title = pick.Media.Title,
                            Poster = pick.Media.Poster,
                            Year = pick.Media.Year,
                            MediaType = pick.Media.MediaType.ToString(),
                            Category = pick.Media.GetCategory(),
                            PredictedRating = pick.Predicted,
                            MatchTier = matchTier,
                            Reason = reason,
                            Source = "ml"
                        });
                        mlCount++;
                    }
                }
            }
        }

        // Tier 2: Hybrid Content-Based Enrichment from TMDB based on user's highest-rated titles
        if (recommendations.Count < limit && myRatedItems.Count > 0)
        {
            var topSeeds = myRatedItems
                .Where(u => u.Rating >= 7.0 && u.MediaItem?.TmdbId != null)
                .OrderByDescending(u => u.Rating)
                .ThenByDescending(u => u.WatchedAt)
                .Take(5)
                .ToList();

            if (topSeeds.Count == 0)
            {
                topSeeds = myRatedItems
                    .Where(u => u.MediaItem?.TmdbId != null)
                    .OrderByDescending(u => u.Rating)
                    .Take(3)
                    .ToList();
            }

            foreach (var seed in topSeeds)
            {
                if (recommendations.Count >= limit) break;
                var seedMedia = seed.MediaItem!;
                var seedTmdbId = seedMedia.TmdbId!.Value;

                try
                {
                    if (seedMedia.MediaType == MediaType.Series)
                    {
                        var similarShows = await _tmdbService.GetTvRecommendationsAsync(seedTmdbId);
                        foreach (var show in similarShows.Where(s => !string.IsNullOrWhiteSpace(s.PosterPath)).Take(10))
                        {
                            if (recommendations.Count >= limit) break;
                            if (!seenTmdbKeys.Add((show.Id, MediaType.Series))) continue;

                            recommendations.Add(new RecommendationItemDto
                            {
                                TmdbId = show.Id,
                                Title = show.Name,
                                Poster = $"https://image.tmdb.org/t/p/w500{show.PosterPath}",
                                Year = ParseYear(show.FirstAirDate),
                                MediaType = "Series",
                                Category = ResolveCategory(MediaType.Series, show.GenreIds, show.OriginalLanguage),
                                VoteAverage = Math.Round(show.VoteAverage, 1),
                                VoteCount = show.VoteCount,
                                Reason = $"Because you liked {seedMedia.Title}",
                                Source = "tmdb"
                            });
                            tmdbCount++;
                        }
                    }
                    else
                    {
                        var similarMovies = await _tmdbService.GetMovieRecommendationsAsync(seedTmdbId);
                        foreach (var movie in similarMovies.Where(m => !string.IsNullOrWhiteSpace(m.PosterPath)).Take(10))
                        {
                            if (recommendations.Count >= limit) break;
                            if (!seenTmdbKeys.Add((movie.Id, MediaType.Movie))) continue;

                            recommendations.Add(new RecommendationItemDto
                            {
                                TmdbId = movie.Id,
                                Title = movie.Title,
                                Poster = $"https://image.tmdb.org/t/p/w500{movie.PosterPath}",
                                Year = ParseYear(movie.ReleaseDate),
                                MediaType = "Movie",
                                Category = ResolveCategory(MediaType.Movie, movie.GenreIds, movie.OriginalLanguage),
                                VoteAverage = Math.Round(movie.VoteAverage, 1),
                                VoteCount = movie.VoteCount,
                                Reason = $"Because you liked {seedMedia.Title}",
                                Source = "tmdb"
                            });
                            tmdbCount++;
                        }
                    }
                }
                catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
                {
                    // Skip TMDB seed gracefully if network request fails.
                }
            }
        }

        // Tier 3: Cold-Start / TMDB Popular fallback (movies + series mix)
        if (recommendations.Count < limit)
        {
            try
            {
                var popularMoviesTask = _tmdbService.GetPopularMoviesAsync();
                var popularShowsTask = _tmdbService.GetPopularTvShowsAsync();
                await Task.WhenAll(popularMoviesTask, popularShowsTask);

                var movies = popularMoviesTask.Result
                    .Where(m => !string.IsNullOrWhiteSpace(m.PosterPath))
                    .ToList();
                var shows = popularShowsTask.Result
                    .Where(s => !string.IsNullOrWhiteSpace(s.PosterPath))
                    .ToList();

                var maxLen = Math.Max(movies.Count, shows.Count);
                for (var i = 0; i < maxLen && recommendations.Count < limit; i++)
                {
                    if (i < movies.Count && recommendations.Count < limit)
                    {
                        var movie = movies[i];
                        if (seenTmdbKeys.Add((movie.Id, MediaType.Movie)))
                        {
                            recommendations.Add(new RecommendationItemDto
                            {
                                TmdbId = movie.Id,
                                Title = movie.Title,
                                Poster = $"https://image.tmdb.org/t/p/w500{movie.PosterPath}",
                                Year = ParseYear(movie.ReleaseDate),
                                MediaType = "Movie",
                                Category = ResolveCategory(MediaType.Movie, movie.GenreIds, movie.OriginalLanguage),
                                VoteAverage = Math.Round(movie.VoteAverage, 1),
                                VoteCount = movie.VoteCount,
                                Reason = "Popular on TMDB",
                                Source = "popular"
                            });
                        }
                    }

                    if (i < shows.Count && recommendations.Count < limit)
                    {
                        var show = shows[i];
                        if (seenTmdbKeys.Add((show.Id, MediaType.Series)))
                        {
                            recommendations.Add(new RecommendationItemDto
                            {
                                TmdbId = show.Id,
                                Title = show.Name,
                                Poster = $"https://image.tmdb.org/t/p/w500{show.PosterPath}",
                                Year = ParseYear(show.FirstAirDate),
                                MediaType = "Series",
                                Category = ResolveCategory(MediaType.Series, show.GenreIds, show.OriginalLanguage),
                                VoteAverage = Math.Round(show.VoteAverage, 1),
                                VoteCount = show.VoteCount,
                                Reason = "Popular on TMDB",
                                Source = "popular"
                            });
                        }
                    }
                }
            }
            catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
            {
                // Return whatever recommendations we have so far.
            }
        }

        string mode;
        string modeLabel;
        string hint;

        if (myRatedItems.Count == 0)
        {
            mode = "cold-start";
            modeLabel = "Starter Picks";
            hint = "Rate a few movies or series in your ranking to unlock personalized ML.NET recommendations!";
        }
        else if (mlCount > 0 && tmdbCount > 0)
        {
            mode = "hybrid";
            modeLabel = "ML.NET Hybrid";
            hint = $"Powered by ML.NET Matrix Factorization ({trainingRatings.Count} ratings across {totalUsersWithRatings} users) + TMDB similarity picks.";
        }
        else if (mlCount > 0)
        {
            mode = "ml";
            modeLabel = "ML.NET Model";
            hint = $"Predicted by ML.NET Matrix Factorization trained on {trainingRatings.Count} ratings from {totalUsersWithRatings} users.";
        }
        else
        {
            mode = "content";
            modeLabel = "Based on Your Taste";
            hint = "Matched to your top-rated titles via TMDB. As more users rate shared titles, ML.NET collaborative matches will appear here.";
        }

        return new RecommendationResponseDto
        {
            Mode = mode,
            ModeLabel = modeLabel,
            Hint = hint,
            TotalRatingsInModel = trainingRatings.Count,
            UsersInModel = totalUsersWithRatings,
            Items = recommendations
        };
    }
}
