namespace backend.DTOs;

public class SeriesFilterDto
{
    public string? Query { get; set; }
    public int? Year { get; set; }
    public int? YearFrom { get; set; }
    public int? YearTo { get; set; }
    public int? GenreId { get; set; }
    public string? GenreIds { get; set; }
    public bool ExcludeAnimation { get; set; }
    public bool ExcludeJapaneseAnimation { get; set; }
    public string? OriginalLanguage { get; set; }
    public string? SortBy { get; set; }
    public int? Page { get; set; }
    public int? MinVotes { get; set; } = 50;
}
