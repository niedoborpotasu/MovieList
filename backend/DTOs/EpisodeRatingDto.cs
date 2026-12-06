namespace backend.DTOs;

public class EpisodeRatingDto
{
    public int SeasonNumber { get; set; }
    public int EpisodeNumber { get; set; }
    public bool IsWatched { get; set; }
    public double? Rating { get; set; }
    public DateTime UpdatedAt { get; set; }
}
