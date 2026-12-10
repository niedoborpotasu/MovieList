namespace backend.DTOs;

public class AdminStatsDto
{
    public int TotalUsers { get; set; }
    public int AdminUsers { get; set; }
    public int DeactivatedUsers { get; set; }
    public int TotalRankingEntries { get; set; }
    public int MovieRankingEntries { get; set; }
    public int SeriesRankingEntries { get; set; }
    public int TotalMediaItems { get; set; }
    public int UniqueMovies { get; set; }
    public int UniqueSeries { get; set; }
}
