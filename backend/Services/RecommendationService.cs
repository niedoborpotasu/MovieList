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
    private const double NeutralRating = 6.5;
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
        if (predictedRating >= 9.0) return ("top", "Top Match");
        if (predictedRating >= 8.0) return ("great", "Great Match");
        if (predictedRating >= 7.0) return ("good", "Good Match");
        return ("mild", "Worth a Look");
    }

    private static string ResolveCategory(MediaType mediaType, List<int>? genreIds, string? originalLanguage)
    {
        var isAnimation = genreIds != null && genreIds.Contains(16);
        var isJapanese = string.Equals(originalLanguage, "ja", StringComparison.OrdinalIgnoreCase);

        if (isAnimation && isJapanese) return mediaType == MediaType.Series ? "Anime" : "Anime Movie";
        if (isAnimation) return mediaType == MediaType.Series ? "Animated Series" : "Animated Movie";
        return mediaType == MediaType.Series ? "Series" : "Movie";
    }

    private sealed class TasteContext
    {
        public Dictionary<int, Dictionary<int, double>> RatingsByUser { get; } = new();
        public Dictionary<int, List<(int UserId, double Rating)>> RatersByMedia { get; } = new();
        public Dictionary<int, double> UserBaselines { get; } = new();
        private readonly Dictionary<(int, int), double> _similarityCache = new();

        public static TasteContext Build(List<UserMediaItem> allUserItems)
        {
            var ctx = new TasteContext();

            foreach (var item in allUserItems)
            {
                if (!item.Rating.HasValue) continue;
                var rating = item.Rating.Value;

                if (!ctx.RatingsByUser.TryGetValue(item.UserId, out var userMap))
                {
                    userMap = new Dictionary<int, double>();
                    ctx.RatingsByUser[item.UserId] = userMap;
                }
                userMap[item.MediaItemId] = rating;

                if (!ctx.RatersByMedia.TryGetValue(item.MediaItemId, out var mediaList))
                {
                    mediaList = new List<(int, double)>();
                    ctx.RatersByMedia[item.MediaItemId] = mediaList;
                }
                mediaList.Add((item.UserId, rating));
            }

            foreach (var (uid, map) in ctx.RatingsByUser)
            {
                var avg = map.Values.Average();
                // Blend personal mean with neutral 6.5 so high-only raters still produce positive deviations
                ctx.UserBaselines[uid] = Math.Clamp(0.4 * avg + 0.6 * NeutralRating, 5.5, 7.5);
            }

            return ctx;
        }

        public double GetBaseline(int userId) =>
            UserBaselines.TryGetValue(userId, out var b) ? b : NeutralRating;

        public double GetSimilarity(int userA, int userB)
        {
            if (userA == userB) return 1.0;
            var key = userA < userB ? (userA, userB) : (userB, userA);
            if (_similarityCache.TryGetValue(key, out var cached))
            {
                return cached;
            }

            if (!RatingsByUser.TryGetValue(userA, out var mapA) ||
                !RatingsByUser.TryGetValue(userB, out var mapB))
            {
                _similarityCache[key] = 0.0;
                return 0.0;
            }

            var baseA = GetBaseline(userA);
            var baseB = GetBaseline(userB);

            double dot = 0;
            double normA = 0;
            double normB = 0;
            int sharedCount = 0;

            foreach (var (mediaId, ratingA) in mapA)
            {
                if (!mapB.TryGetValue(mediaId, out var ratingB)) continue;
                var diffA = ratingA - baseA;
                var diffB = ratingB - baseB;
                dot += diffA * diffB;
                normA += diffA * diffA;
                normB += diffB * diffB;
                sharedCount++;
            }

            double similarity = 0.0;
            if (sharedCount > 0 && normA > 1e-6 && normB > 1e-6)
            {
                var cosine = dot / (Math.Sqrt(normA) * Math.Sqrt(normB));
                // Shrinkage prevents 1 shared movie from producing an overconfident +/-1.0 similarity
                var shrinkage = sharedCount / (sharedCount + 1.0);
                similarity = cosine * shrinkage;
            }

            _similarityCache[key] = similarity;
            return similarity;
        }

        public List<RatingEntry> BuildCenteredTrainingEntries()
        {
            var entries = new List<RatingEntry>();
            foreach (var (uid, map) in RatingsByUser)
            {
                var baseline = GetBaseline(uid);
                foreach (var (mediaId, rating) in map)
                {
                    entries.Add(new RatingEntry
                    {
                        UserId = uid,
                        MediaItemId = mediaId,
                        Label = (float)(rating - baseline)
                    });
                }
            }

            return entries;
        }
    }

    private static double? PredictHybridUserScore(
        int targetUserId,
        int mediaItemId,
        TasteContext taste,
        CachedMlModel? trained,
        PredictionEngine<RatingEntry, RatingPrediction>? predictionEngine)
    {
        if (!taste.RatersByMedia.TryGetValue(mediaItemId, out var raters) || raters.Count == 0)
        {
            return null;
        }

        double weightedDevSum = 0;
        double absSimSum = 0;

        foreach (var (otherUserId, otherRating) in raters)
        {
            if (otherUserId == targetUserId) continue;

            var sim = taste.GetSimilarity(targetUserId, otherUserId);
            if (Math.Abs(sim) < 0.05) continue;

            var otherDev = otherRating - taste.GetBaseline(otherUserId);
            weightedDevSum += sim * otherDev;
            absSimSum += Math.Abs(sim);
        }

        // Require actual taste-overlap evidence with at least one rater of this title
        if (absSimSum < 0.05)
        {
            return null;
        }

        var targetBaseline = taste.GetBaseline(targetUserId);
        var cfDev = weightedDevSum / (absSimSum + 0.35);
        var effectiveBase = weightedDevSum < 0
            ? Math.Min(targetBaseline, NeutralRating)
            : targetBaseline;
        var cfScore = Math.Clamp(effectiveBase + cfDev, 1.0, 10.0);

        double finalScore = cfScore;

        if (predictionEngine != null &&
            trained != null &&
            trained.KnownUserIds.Contains(targetUserId) &&
            trained.KnownMediaItemIds.Contains(mediaItemId))
        {
            var pred = predictionEngine.Predict(new RatingEntry
            {
                UserId = targetUserId,
                MediaItemId = mediaItemId
            });

            if (!float.IsNaN(pred.Score) && !float.IsInfinity(pred.Score))
            {
                var mlDev = Math.Clamp(pred.Score, -3.5f, 3.5f);
                var mlScore = Math.Clamp(targetBaseline + mlDev, 1.0, 10.0);
                finalScore = 0.45 * mlScore + 0.55 * cfScore;

                // Never allow sparse MF noise to override net-negative neighborhood taste evidence
                if (weightedDevSum <= 0)
                {
                    finalScore = Math.Min(finalScore, cfScore);
                }
            }
        }

        return Math.Clamp(Math.Round(finalScore, 1), 1.0, 10.0);
    }

    private CachedMlModel? GetOrTrainModel(List<RatingEntry> centeredRatings)
    {
        var modelCacheKey = CurrentModelCacheKey;
        if (_cache.TryGetValue(modelCacheKey, out CachedMlModel? cached) && cached != null)
        {
            return cached;
        }

        var distinctUsers = centeredRatings.Select(r => r.UserId).ToHashSet();
        var distinctMedia = centeredRatings.Select(r => r.MediaItemId).ToHashSet();

        if (distinctUsers.Count < MinUsersForMl || centeredRatings.Count < MinRatingsForMl || distinctMedia.Count < 2)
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
            var trainingDataView = mlContext.Data.LoadFromEnumerable(centeredRatings);

            var options = new MatrixFactorizationTrainer.Options
            {
                MatrixColumnIndexColumnName = "UserIdEncoded",
                MatrixRowIndexColumnName = "MediaItemIdEncoded",
                LabelColumnName = nameof(RatingEntry.Label),
                NumberOfIterations = 25,
                ApproximationRank = Math.Clamp(Math.Min(distinctUsers.Count, Math.Max(2, distinctMedia.Count / 2)), 2, 8),
                Lambda = 0.1,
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
                centeredRatings.Count,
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

        await AttachAudienceStatsAsync(pageItems);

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

        var tasteContext = TasteContext.Build(allUserItems);
        var trainingRatings = tasteContext.BuildCenteredTrainingEntries();

        var totalUsersWithRatings = trainingRatings.Select(r => r.UserId).Distinct().Count();
        var recommendations = new List<RecommendationItemDto>();
        var mlCount = 0;
        var tmdbCount = 0;

        // Tier 1: Mean-Centered ML.NET Matrix Factorization + Taste-Similarity Collaborative Filtering
        if (myRatedItems.Count > 0)
        {
            var trained = GetOrTrainModel(trainingRatings);
            var candidateMedia = allUserItems
                .Where(u => u.Rating.HasValue && u.UserId != userId && !seenMediaIds.Contains(u.MediaItemId))
                .Select(u => u.MediaItem!)
                .Where(m => m.TmdbId.HasValue && !seenTmdbKeys.Contains((m.TmdbId.Value, m.MediaType)))
                .GroupBy(m => m.Id)
                .Select(g => g.First())
                .ToList();

            if (candidateMedia.Count > 0)
            {
                PredictionEngine<RatingEntry, RatingPrediction>? predictionEngine = null;
                try
                {
                    if (trained != null)
                    {
                        predictionEngine = trained.Context.Model
                            .CreatePredictionEngine<RatingEntry, RatingPrediction>(trained.Model);
                    }

                    var scored = new List<(MediaItem Media, double Predicted)>();
                    foreach (var media in candidateMedia)
                    {
                        var predicted = PredictHybridUserScore(
                            userId,
                            media.Id,
                            tasteContext,
                            trained,
                            predictionEngine);

                        if (predicted.HasValue && predicted.Value >= 6.0)
                        {
                            scored.Add((media, predicted.Value));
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
                finally
                {
                    predictionEngine?.Dispose();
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
                                Reason = "Popular Now",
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
                                Reason = "Popular Now",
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
            hint = "Rate a few movies or series in your ranking to unlock personalized recommendations.";
        }
        else if (mlCount > 0 && tmdbCount > 0)
        {
            mode = "hybrid";
            modeLabel = "MovieList Engine • Mix";
            hint = "Personalized picks from viewers with similar taste, expanded with titles like your favorites.";
        }
        else if (mlCount > 0)
        {
            mode = "ml";
            modeLabel = "MovieList Engine";
            hint = "Personalized picks tailored to your ratings and viewers with similar taste.";
        }
        else
        {
            mode = "content";
            modeLabel = "Based on Favorites";
            hint = "Titles similar to your highest-rated movies and series.";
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

    private static string NormalizeMediaTypeFilter(string? mediaType)
    {
        return mediaType?.Trim().ToLowerInvariant() switch
        {
            "movie" or "movies" => "movie",
            "series" or "tv" => "series",
            _ => "all"
        };
    }

    private static bool MatchesMediaTypeFilter(MediaType mediaType, string normalizedFilter)
    {
        return normalizedFilter switch
        {
            "movie" => mediaType != MediaType.Series,
            "series" => mediaType == MediaType.Series,
            _ => true
        };
    }

    private sealed class GroupTmdbCandidate
    {
        public int TmdbId { get; init; }
        public MediaType MediaType { get; init; }
        public string Title { get; init; } = string.Empty;
        public string Poster { get; init; } = string.Empty;
        public int? Year { get; init; }
        public string Category { get; init; } = "Movie";
        public double VoteAverage { get; init; }
        public int VoteCount { get; init; }
        public HashSet<int> MatchedUserIds { get; } = new();
        public List<(int UserId, string OwnerLabel, string SeedTitle)> Seeds { get; } = new();
    }

    public async Task<RecommendationResponseDto> GetGroupRecommendationsAsync(
        int currentUserId,
        GroupRecommendationRequestDto request)
    {
        var requestedFriendIds = (request.FriendIds ?? new List<int>())
            .Where(id => id > 0 && id != currentUserId)
            .Distinct()
            .OrderBy(id => id)
            .ToList();

        if (requestedFriendIds.Count == 0)
        {
            throw new InvalidOperationException("Select at least one friend for group recommendations.");
        }

        // Verify all selected users are active, accepted friends with visible rankings
        var validFriendships = await _context.Friendships
            .AsNoTracking()
            .Include(f => f.Requester)
            .Include(f => f.Addressee)
            .Where(f => f.Status == FriendshipStatus.Accepted &&
                        f.Requester.IsActive && f.Addressee.IsActive &&
                        ((f.RequesterId == currentUserId && requestedFriendIds.Contains(f.AddresseeId)) ||
                         (f.AddresseeId == currentUserId && requestedFriendIds.Contains(f.RequesterId))))
            .ToListAsync();

        var validFriendsById = validFriendships
            .Select(f => f.RequesterId == currentUserId ? f.Addressee : f.Requester)
            .Where(u => u.RankingVisibility != RankingVisibility.Private)
            .GroupBy(u => u.Id)
            .ToDictionary(g => g.Key, g => g.First());

        if (validFriendsById.Count != requestedFriendIds.Count)
        {
            throw new InvalidOperationException("All selected users must be active friends with visible rankings.");
        }

        var currentUser = await _context.Users
            .AsNoTracking()
            .FirstOrDefaultAsync(u => u.Id == currentUserId && u.IsActive);

        if (currentUser == null)
        {
            throw new InvalidOperationException("Current user not found.");
        }

        var participantIds = new List<int> { currentUserId };
        participantIds.AddRange(requestedFriendIds);
        var participantSet = participantIds.ToHashSet();

        var allowRewatchIds = (request.AllowRewatchUserIds ?? new List<int>())
            .Where(id => participantSet.Contains(id))
            .Distinct()
            .OrderBy(id => id)
            .ToList();

        var mediaTypeFilter = NormalizeMediaTypeFilter(request.MediaType);
        var page = Math.Max(1, request.Page);
        var pageSize = Math.Clamp(request.PageSize, 1, 20);

        var cacheKey = $"ml_group_rec_pool:{Volatile.Read(ref _cacheVersion)}:{currentUserId}:{string.Join(",", requestedFriendIds)}:{string.Join(",", allowRewatchIds)}:{mediaTypeFilter}";
        if (request.Refresh)
        {
            _cache.Remove(cacheKey);
        }

        if (!_cache.TryGetValue(cacheKey, out RecommendationResponseDto? fullPool) || fullPool == null)
        {
            var usernames = new Dictionary<int, string>
            {
                [currentUserId] = currentUser.Username
            };
            foreach (var kvp in validFriendsById)
            {
                usernames[kvp.Key] = kvp.Value.Username;
            }

            fullPool = await BuildGroupRecommendationPoolAsync(
                currentUserId,
                participantIds,
                allowRewatchIds.ToHashSet(),
                usernames,
                mediaTypeFilter,
                MaxPoolSize);

            _cache.Set(cacheKey, fullPool, UserPoolCacheDuration);
        }

        var totalItems = fullPool.Items.Count;
        var totalPages = Math.Max(1, (int)Math.Ceiling(totalItems / (double)pageSize));
        var pageItems = fullPool.Items
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .ToList();

        await AttachAudienceStatsAsync(pageItems);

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

    private sealed record AudienceStats(double VoteAverage, int VoteCount);

    private async Task AttachAudienceStatsAsync(List<RecommendationItemDto> items)
    {
        var missing = items
            .Where(i => i.TmdbId > 0 && (!i.VoteAverage.HasValue || !i.VoteCount.HasValue))
            .ToList();

        if (missing.Count == 0) return;

        var tasks = missing.Select(async item =>
        {
            var isSeries = string.Equals(item.MediaType, "Series", StringComparison.OrdinalIgnoreCase);
            var cacheKey = $"tmdb_audience_stats:{(isSeries ? "tv" : "movie")}:{item.TmdbId}";

            if (_cache.TryGetValue(cacheKey, out AudienceStats? cached) && cached != null)
            {
                item.VoteAverage = cached.VoteAverage;
                item.VoteCount = cached.VoteCount;
                return;
            }

            try
            {
                AudienceStats? resolved = null;
                if (isSeries)
                {
                    var show = await _tmdbService.GetTvShowBasicDetailsAsync(item.TmdbId);
                    if (show != null)
                    {
                        resolved = new AudienceStats(Math.Round(show.VoteAverage, 1), show.VoteCount);
                    }
                }
                else
                {
                    var movie = await _tmdbService.GetMovieBasicDetailsAsync(item.TmdbId);
                    if (movie != null)
                    {
                        resolved = new AudienceStats(Math.Round(movie.VoteAverage, 1), movie.VoteCount);
                    }
                }

                if (resolved != null)
                {
                    _cache.Set(cacheKey, resolved, TimeSpan.FromHours(6));
                    item.VoteAverage = resolved.VoteAverage;
                    item.VoteCount = resolved.VoteCount;
                }
            }
            catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
            {
                // Leave audience stats empty if TMDB is temporarily unavailable
            }
        });

        await Task.WhenAll(tasks);
    }

    private async Task<RecommendationResponseDto> BuildGroupRecommendationPoolAsync(
        int currentUserId,
        List<int> participantIds,
        HashSet<int> allowRewatchSet,
        Dictionary<int, string> usernames,
        string mediaTypeFilter,
        int limit)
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

        var tasteContext = TasteContext.Build(allUserItems);
        var trainingRatings = tasteContext.BuildCenteredTrainingEntries();

        var totalUsersWithRatings = trainingRatings.Select(r => r.UserId).Distinct().Count();
        var participantSet = participantIds.ToHashSet();

        // Build per-participant lookup by MediaItemId and by (TmdbId, MediaType)
        var participantEntriesByMedia = new Dictionary<int, Dictionary<int, UserMediaItem>>();
        var participantEntriesByTmdb = new Dictionary<int, Dictionary<(int TmdbId, MediaType MediaType), UserMediaItem>>();
        var participantItemsByUser = new Dictionary<int, List<UserMediaItem>>();

        foreach (var uid in participantIds)
        {
            participantEntriesByMedia[uid] = new Dictionary<int, UserMediaItem>();
            participantEntriesByTmdb[uid] = new Dictionary<(int, MediaType), UserMediaItem>();
            participantItemsByUser[uid] = new List<UserMediaItem>();
        }

        foreach (var entry in allUserItems)
        {
            if (!participantSet.Contains(entry.UserId) || entry.MediaItem == null) continue;

            participantItemsByUser[entry.UserId].Add(entry);
            participantEntriesByMedia[entry.UserId][entry.MediaItemId] = entry;
            if (entry.MediaItem.TmdbId.HasValue)
            {
                participantEntriesByTmdb[entry.UserId][(entry.MediaItem.TmdbId.Value, entry.MediaItem.MediaType)] = entry;
            }
        }

        string DisplayName(int uid) => uid == currentUserId ? "You" : usernames.GetValueOrDefault(uid, "Friend");

        bool IsBlockedForTmdbKey((int TmdbId, MediaType MediaType) key, out List<string> rewatchNames, out List<string> toWatchNames)
        {
            rewatchNames = new List<string>();
            toWatchNames = new List<string>();

            foreach (var uid in participantIds)
            {
                if (!participantEntriesByTmdb[uid].TryGetValue(key, out var entry)) continue;

                var status = entry.WatchStatus ?? WatchStatus.Planning;
                if (status == WatchStatus.Dropped)
                {
                    return true;
                }

                if (status == WatchStatus.Planning)
                {
                    toWatchNames.Add(DisplayName(uid));
                    continue;
                }

                // Already watched (Completed / Watching / OnHold)
                if (!allowRewatchSet.Contains(uid))
                {
                    return true;
                }

                if (entry.Rating.HasValue && entry.Rating.Value < 7.0)
                {
                    return true;
                }

                rewatchNames.Add(DisplayName(uid));
            }

            return false;
        }

        var recommendations = new List<RecommendationItemDto>();
        var addedTmdbKeys = new HashSet<(int, MediaType)>();
        var engineCount = 0;
        var tmdbCount = 0;

        // Tier 1: Group MovieList Engine (ML.NET Matrix Factorization + Shared Watchlist + Rewatch-Allowed Favorites)
        var trained = GetOrTrainModel(trainingRatings);
        var candidateMedia = allUserItems
            .Where(u => u.MediaItem != null &&
                        u.MediaItem.TmdbId.HasValue &&
                        MatchesMediaTypeFilter(u.MediaItem.MediaType, mediaTypeFilter) &&
                        (u.Rating.HasValue || (participantSet.Contains(u.UserId) && u.WatchStatus == WatchStatus.Planning)))
            .Select(u => u.MediaItem!)
            .GroupBy(m => m.Id)
            .Select(g => g.First())
            .ToList();

        if (candidateMedia.Count > 0)
        {
            PredictionEngine<RatingEntry, RatingPrediction>? predictionEngine = null;
            try
            {
                if (trained != null)
                {
                    predictionEngine = trained.Context.Model
                        .CreatePredictionEngine<RatingEntry, RatingPrediction>(trained.Model);
                }

                var scoredGroup = new List<(
                    MediaItem Media,
                    double GroupScore,
                    List<string> RewatchFor,
                    List<string> ToWatchFor)>();

                foreach (var media in candidateMedia)
                {
                    var key = (media.TmdbId!.Value, media.MediaType);
                    var knownScores = new List<double>();
                    var rewatchFor = new List<string>();
                    var toWatchFor = new List<string>();
                    var missingCount = 0;
                    var hasMlSignal = false;
                    var hasToWatchSignal = false;
                    var rejected = false;

                    foreach (var uid in participantIds)
                    {
                        participantEntriesByMedia[uid].TryGetValue(media.Id, out var entry);
                        if (entry == null)
                        {
                            participantEntriesByTmdb[uid].TryGetValue(key, out entry);
                        }

                        if (entry != null)
                        {
                            var status = entry.WatchStatus ?? WatchStatus.Planning;
                            if (status == WatchStatus.Dropped)
                            {
                                rejected = true;
                                break;
                            }

                            if (status != WatchStatus.Planning)
                            {
                                // Already watched by this participant
                                if (!allowRewatchSet.Contains(uid))
                                {
                                    rejected = true;
                                    break;
                                }

                                if (entry.Rating.HasValue && entry.Rating.Value < 7.0)
                                {
                                    rejected = true;
                                    break;
                                }

                                var rewatchScore = Math.Min(entry.Rating ?? 8.0, 9.5);
                                knownScores.Add(rewatchScore);
                                rewatchFor.Add(DisplayName(uid));
                                continue;
                            }

                            // On this participant's Watchlist (To Watch)
                            toWatchFor.Add(DisplayName(uid));
                            hasToWatchSignal = true;
                        }

                        // Predict with mean-centered ML.NET + taste-similarity CF
                        var predicted = PredictHybridUserScore(
                            uid,
                            media.Id,
                            tasteContext,
                            trained,
                            predictionEngine);

                        if (predicted.HasValue)
                        {
                            // Least-misery guard: reject if engine expects someone (who didn't watchlist it) to dislike it
                            if (predicted.Value < 6.0 && entry == null)
                            {
                                rejected = true;
                                break;
                            }

                            knownScores.Add(entry != null ? Math.Max(predicted.Value, 8.0) : predicted.Value);
                            hasMlSignal = true;
                        }
                        else if (entry != null)
                        {
                            // Positive prior for Watchlist item not yet in ML matrix
                            knownScores.Add(8.2);
                        }
                        else
                        {
                            missingCount++;
                        }
                    }

                    if (rejected) continue;
                    if (!hasMlSignal && !hasToWatchSignal && rewatchFor.Count == 0) continue;
                    if (knownScores.Count == 0) continue;

                    // If only rewatch users have signal (cold-start companions), require a strong rewatch favorite
                    if (!hasMlSignal && !hasToWatchSignal && knownScores.Average() < 8.0) continue;

                    var allScores = new List<double>(knownScores);
                    if (missingCount > 0)
                    {
                        var regressedPrior = Math.Clamp((knownScores.Average() + 7.4) / 2.0, 6.2, 8.4);
                        for (var i = 0; i < missingCount; i++)
                        {
                            allScores.Add(regressedPrior);
                        }
                    }

                    var avgScore = allScores.Average();
                    var minScore = allScores.Min();
                    var watchlistRatio = toWatchFor.Count / (double)participantIds.Count;
                    var toWatchBonus = toWatchFor.Count switch
                    {
                        0 => 0.0,
                        1 => 0.45,
                        _ => 0.8 + watchlistRatio * 1.2
                    };

                    var groupScore = Math.Clamp(
                        Math.Round(0.65 * avgScore + 0.35 * minScore + toWatchBonus, 1),
                        1.0,
                        10.0);

                    if (groupScore >= 6.0)
                    {
                        scoredGroup.Add((media, groupScore, rewatchFor, toWatchFor));
                    }
                }

                var orderedGroup = scoredGroup
                    .OrderByDescending(s => s.ToWatchFor.Count >= 2 ? 1 : 0)
                    .ThenByDescending(s => s.GroupScore)
                    .ThenByDescending(s => s.ToWatchFor.Count)
                    .ThenBy(s => s.RewatchFor.Count)
                    .Take(limit);

                foreach (var pick in orderedGroup)
                {
                    var key = (pick.Media.TmdbId!.Value, pick.Media.MediaType);
                    if (!addedTmdbKeys.Add(key)) continue;

                    var (matchTier, tierReason) = ResolveMlMatchTier(pick.GroupScore);
                    string reason;
                    if (pick.ToWatchFor.Count >= 2)
                    {
                        reason = $"Shared Watchlist ({pick.ToWatchFor.Count}/{participantIds.Count}) • {tierReason}";
                    }
                    else if (pick.ToWatchFor.Count == 1)
                    {
                        var ownerWatchlist = pick.ToWatchFor[0] == "You"
                            ? "your Watchlist"
                            : $"{pick.ToWatchFor[0]}'s Watchlist";
                        reason = $"{tierReason} • On {ownerWatchlist}";
                    }
                    else
                    {
                        reason = tierReason;
                    }

                    recommendations.Add(new RecommendationItemDto
                    {
                        TmdbId = pick.Media.TmdbId.Value,
                        Title = pick.Media.Title,
                        Poster = pick.Media.Poster,
                        Year = pick.Media.Year,
                        MediaType = pick.Media.MediaType.ToString(),
                        Category = pick.Media.GetCategory(),
                        PredictedRating = pick.GroupScore,
                        MatchTier = matchTier,
                        Reason = reason,
                        Source = "ml",
                        RewatchFor = pick.RewatchFor.Count > 0 ? pick.RewatchFor : null,
                        ToWatchFor = pick.ToWatchFor.Count > 0 ? pick.ToWatchFor : null
                    });
                    engineCount++;
                }
            }
            finally
            {
                predictionEngine?.Dispose();
            }
        }

        // Tier 2: Cross-User TMDB Similarity (prioritizing overlapping taste across group members)
        if (recommendations.Count < limit)
        {
            var seeds = new List<(int UserId, string OwnerLabel, MediaItem Media)>();
            var maxSeedsPerUser = Math.Max(1, Math.Min(3, 12 / participantIds.Count));

            foreach (var uid in participantIds)
            {
                var userItems = participantItemsByUser[uid];
                var userTopRated = userItems
                    .Where(u => u.Rating >= 7.0 &&
                                u.MediaItem?.TmdbId != null &&
                                MatchesMediaTypeFilter(u.MediaItem.MediaType, mediaTypeFilter))
                    .OrderByDescending(u => u.Rating)
                    .ThenByDescending(u => u.WatchedAt)
                    .Take(maxSeedsPerUser)
                    .ToList();

                if (userTopRated.Count == 0)
                {
                    userTopRated = userItems
                        .Where(u => u.WatchStatus == WatchStatus.Planning &&
                                    u.MediaItem?.TmdbId != null &&
                                    MatchesMediaTypeFilter(u.MediaItem.MediaType, mediaTypeFilter))
                        .Take(Math.Min(2, maxSeedsPerUser))
                        .ToList();
                }

                foreach (var item in userTopRated)
                {
                    seeds.Add((uid, DisplayName(uid), item.MediaItem!));
                }
            }

            var tmdbCandidates = new Dictionary<(int TmdbId, MediaType MediaType), GroupTmdbCandidate>();

            foreach (var seed in seeds.Take(12))
            {
                var seedTmdbId = seed.Media.TmdbId!.Value;
                try
                {
                    if (seed.Media.MediaType == MediaType.Series)
                    {
                        var similarShows = await _tmdbService.GetTvRecommendationsAsync(seedTmdbId);
                        foreach (var show in similarShows.Where(s => !string.IsNullOrWhiteSpace(s.PosterPath)).Take(10))
                        {
                            var key = (show.Id, MediaType.Series);
                            if (addedTmdbKeys.Contains(key)) continue;

                            if (!tmdbCandidates.TryGetValue(key, out var candidate))
                            {
                                candidate = new GroupTmdbCandidate
                                {
                                    TmdbId = show.Id,
                                    MediaType = MediaType.Series,
                                    Title = show.Name,
                                    Poster = $"https://image.tmdb.org/t/p/w500{show.PosterPath}",
                                    Year = ParseYear(show.FirstAirDate),
                                    Category = ResolveCategory(MediaType.Series, show.GenreIds, show.OriginalLanguage),
                                    VoteAverage = Math.Round(show.VoteAverage, 1),
                                    VoteCount = show.VoteCount
                                };
                                tmdbCandidates[key] = candidate;
                            }

                            if (candidate.MatchedUserIds.Add(seed.UserId))
                            {
                                candidate.Seeds.Add((seed.UserId, seed.OwnerLabel, seed.Media.Title));
                            }
                        }
                    }
                    else
                    {
                        var similarMovies = await _tmdbService.GetMovieRecommendationsAsync(seedTmdbId);
                        foreach (var movie in similarMovies.Where(m => !string.IsNullOrWhiteSpace(m.PosterPath)).Take(10))
                        {
                            var key = (movie.Id, MediaType.Movie);
                            if (addedTmdbKeys.Contains(key)) continue;

                            if (!tmdbCandidates.TryGetValue(key, out var candidate))
                            {
                                candidate = new GroupTmdbCandidate
                                {
                                    TmdbId = movie.Id,
                                    MediaType = MediaType.Movie,
                                    Title = movie.Title,
                                    Poster = $"https://image.tmdb.org/t/p/w500{movie.PosterPath}",
                                    Year = ParseYear(movie.ReleaseDate),
                                    Category = ResolveCategory(MediaType.Movie, movie.GenreIds, movie.OriginalLanguage),
                                    VoteAverage = Math.Round(movie.VoteAverage, 1),
                                    VoteCount = movie.VoteCount
                                };
                                tmdbCandidates[key] = candidate;
                            }

                            if (candidate.MatchedUserIds.Add(seed.UserId))
                            {
                                candidate.Seeds.Add((seed.UserId, seed.OwnerLabel, seed.Media.Title));
                            }
                        }
                    }
                }
                catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
                {
                    // Gracefully skip unavailable TMDB seed
                }
            }

            var filteredTmdb = new List<(GroupTmdbCandidate Candidate, List<string> RewatchFor, List<string> ToWatchFor)>();
            foreach (var candidate in tmdbCandidates.Values)
            {
                var key = (candidate.TmdbId, candidate.MediaType);
                if (addedTmdbKeys.Contains(key)) continue;
                if (IsBlockedForTmdbKey(key, out var rewatchFor, out var toWatchFor)) continue;

                filteredTmdb.Add((candidate, rewatchFor, toWatchFor));
            }

            foreach (var item in filteredTmdb
                .OrderByDescending(x => x.ToWatchFor.Count)
                .ThenByDescending(x => x.Candidate.MatchedUserIds.Count)
                .ThenByDescending(x => x.Candidate.VoteAverage)
                .ThenByDescending(x => x.Candidate.VoteCount))
            {
                if (recommendations.Count >= limit) break;

                var c = item.Candidate;
                var key = (c.TmdbId, c.MediaType);
                if (!addedTmdbKeys.Add(key)) continue;

                string reason;
                if (c.MatchedUserIds.Count >= 2)
                {
                    var seedTitles = c.Seeds
                        .Select(s => s.SeedTitle)
                        .Distinct(StringComparer.OrdinalIgnoreCase)
                        .Take(2)
                        .ToList();
                    reason = seedTitles.Count >= 2
                        ? $"Matches {c.MatchedUserIds.Count} tastes ({seedTitles[0]} & {seedTitles[1]})"
                        : $"Matches {c.MatchedUserIds.Count} tastes ({seedTitles[0]})";
                }
                else
                {
                    var onlySeed = c.Seeds[0];
                    reason = onlySeed.UserId == currentUserId
                        ? $"Because you liked {onlySeed.SeedTitle}"
                        : $"Because {onlySeed.OwnerLabel} liked {onlySeed.SeedTitle}";
                }

                recommendations.Add(new RecommendationItemDto
                {
                    TmdbId = c.TmdbId,
                    Title = c.Title,
                    Poster = c.Poster,
                    Year = c.Year,
                    MediaType = c.MediaType == MediaType.Series ? "Series" : "Movie",
                    Category = c.Category,
                    VoteAverage = c.VoteAverage,
                    VoteCount = c.VoteCount,
                    Reason = reason,
                    Source = "tmdb",
                    RewatchFor = item.RewatchFor.Count > 0 ? item.RewatchFor : null,
                    ToWatchFor = item.ToWatchFor.Count > 0 ? item.ToWatchFor : null
                });
                tmdbCount++;
            }
        }

        // Tier 3: Popular fallback for groups with limited ratings
        if (recommendations.Count < limit)
        {
            try
            {
                var movies = new List<TmdbMovieDto>();
                var shows = new List<TmdbTvDto>();

                if (mediaTypeFilter != "series")
                {
                    movies = (await _tmdbService.GetPopularMoviesAsync())
                        .Where(m => !string.IsNullOrWhiteSpace(m.PosterPath))
                        .ToList();
                }

                if (mediaTypeFilter != "movie")
                {
                    shows = (await _tmdbService.GetPopularTvShowsAsync())
                        .Where(s => !string.IsNullOrWhiteSpace(s.PosterPath))
                        .ToList();
                }

                var maxLen = Math.Max(movies.Count, shows.Count);
                for (var i = 0; i < maxLen && recommendations.Count < limit; i++)
                {
                    if (i < movies.Count && recommendations.Count < limit)
                    {
                        var movie = movies[i];
                        var key = (movie.Id, MediaType.Movie);
                        if (!addedTmdbKeys.Contains(key) &&
                            !IsBlockedForTmdbKey(key, out var rewatchFor, out var toWatchFor) &&
                            addedTmdbKeys.Add(key))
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
                                Reason = "Popular Now",
                                Source = "popular",
                                RewatchFor = rewatchFor.Count > 0 ? rewatchFor : null,
                                ToWatchFor = toWatchFor.Count > 0 ? toWatchFor : null
                            });
                        }
                    }

                    if (i < shows.Count && recommendations.Count < limit)
                    {
                        var show = shows[i];
                        var key = (show.Id, MediaType.Series);
                        if (!addedTmdbKeys.Contains(key) &&
                            !IsBlockedForTmdbKey(key, out var rewatchFor, out var toWatchFor) &&
                            addedTmdbKeys.Add(key))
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
                                Reason = "Popular Now",
                                Source = "popular",
                                RewatchFor = rewatchFor.Count > 0 ? rewatchFor : null,
                                ToWatchFor = toWatchFor.Count > 0 ? toWatchFor : null
                            });
                        }
                    }
                }
            }
            catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
            {
                // Return recommendations collected so far
            }
        }

        var groupSize = participantIds.Count;
        string mode;
        string modeLabel;
        string hint;

        if (engineCount > 0 && tmdbCount > 0)
        {
            mode = "hybrid";
            modeLabel = "MovieList Engine • Group Mix";
            hint = $"Balanced for {groupSize} viewers using your shared watchlists, ratings, and taste overlap.";
        }
        else if (engineCount > 0)
        {
            mode = "ml";
            modeLabel = "MovieList Engine • Group";
            hint = $"Balanced for {groupSize} viewers so everyone gets a great pick, prioritizing shared watchlists.";
        }
        else if (tmdbCount > 0)
        {
            mode = "content";
            modeLabel = "Group Taste Match";
            hint = $"Titles matching favorites across your group of {groupSize} viewers.";
        }
        else
        {
            mode = "cold-start";
            modeLabel = "Starter Picks";
            hint = $"Popular unseen picks for your group of {groupSize}. Rate or add titles to your watchlists for tailored group matches.";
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
