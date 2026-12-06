namespace backend.DTOs;

public class SeasonRatingDto
{
    public int SeasonNumber { get; set; }
    public double? Rating { get; set; }
    public DateTime UpdatedAt { get; set; }
}
