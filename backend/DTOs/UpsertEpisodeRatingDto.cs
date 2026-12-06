namespace backend.DTOs;

public class UpsertEpisodeRatingDto
{
    public int SeasonNumber { get; set; }
    public int EpisodeNumber { get; set; }
    public bool IsWatched { get; set; }
    public double? Rating { get; set; }
}
