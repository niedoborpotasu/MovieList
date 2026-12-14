namespace backend.Models;

public class MediaItem
{
    public int Id { get; set; }
    public int? TmdbId { get; set; }
    public string Title { get; set; } = string.Empty;
    public string? Poster { get; set; }
    public int? Year { get; set; }
    public string? Description { get; set; }
    public double? Rating { get; set; }
    public MediaType MediaType { get; set; }
    public bool IsAnimation { get; set; }
    public string? OriginalLanguage { get; set; }
    public double? Popularity { get; set; }

    public string GetCategory()
    {
        var isJapanese = string.Equals(OriginalLanguage, "ja", StringComparison.OrdinalIgnoreCase);
        if (IsAnimation && isJapanese)
        {
            return MediaType == MediaType.Series ? "Anime" : "Anime Movie";
        }

        if (IsAnimation)
        {
            return MediaType == MediaType.Series ? "Animated Series" : "Animated Movie";
        }

        return MediaType == MediaType.Series ? "Series" : "Movie";
    }
}
