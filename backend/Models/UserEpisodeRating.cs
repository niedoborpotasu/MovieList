namespace backend.Models;

public class UserEpisodeRating
{
    public int Id { get; set; }
    public int UserId { get; set; }
    public User User { get; set; } = null!;
    public int SeriesTmdbId { get; set; }
    public int SeasonNumber { get; set; }
    public int EpisodeNumber { get; set; }
    public bool IsWatched { get; set; }
    public double? Rating { get; set; }
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}
