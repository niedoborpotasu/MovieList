namespace backend.DTOs;

public class SeriesProgressDto
{
    public List<SeasonRatingDto> Seasons { get; set; } = new();
    public List<EpisodeRatingDto> Episodes { get; set; } = new();
}
