namespace backend.DTOs;

public class RankingItemDto
{
    public int Id { get; set; }
    public int MediaItemId { get; set; }
    public int? TmdbId { get; set; }
    public string Title { get; set; } = string.Empty;
    public string? Poster { get; set; }
    public int? Year { get; set; }
    public string WatchStatus { get; set; } = string.Empty;
    public double? Rating { get; set; }
    public string? Review { get; set; }
    public string MediaType { get; set; } = "Movie";
    public string Category { get; set; } = "Movie";
    public List<SeasonRatingDto> SeasonRatings { get; set; } = new();
    public List<EpisodeRatingDto> EpisodeRatings { get; set; } = new();
}
