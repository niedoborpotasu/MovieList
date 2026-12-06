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
    public double? Popularity { get; set; }
}
