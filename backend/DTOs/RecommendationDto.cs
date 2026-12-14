namespace backend.DTOs;

public class RecommendationItemDto
{
    public int TmdbId { get; set; }
    public string Title { get; set; } = string.Empty;
    public string? Poster { get; set; }
    public int? Year { get; set; }
    public string MediaType { get; set; } = "Movie";
    public string Category { get; set; } = "Movie";
    public double? PredictedRating { get; set; }
    public string? MatchTier { get; set; }
    public double? VoteAverage { get; set; }
    public int? VoteCount { get; set; }
    public string Reason { get; set; } = string.Empty;
    public string Source { get; set; } = "ml";
    public List<string>? RewatchFor { get; set; }
    public List<string>? ToWatchFor { get; set; }
}

public class GroupRecommendationRequestDto
{
    public List<int> FriendIds { get; set; } = new();
    public List<int> AllowRewatchUserIds { get; set; } = new();
    public string? MediaType { get; set; }
    public int Page { get; set; } = 1;
    public int PageSize { get; set; } = 10;
    public bool Refresh { get; set; }
}

public class RecommendationResponseDto
{
    public string Mode { get; set; } = "cold-start";
    public string ModeLabel { get; set; } = "Starter Picks";
    public string Hint { get; set; } = string.Empty;
    public int TotalRatingsInModel { get; set; }
    public int UsersInModel { get; set; }
    public int Page { get; set; } = 1;
    public int TotalPages { get; set; } = 1;
    public bool HasMore { get; set; }
    public List<RecommendationItemDto> Items { get; set; } = new();
}
