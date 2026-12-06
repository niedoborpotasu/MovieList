namespace backend.DTOs;

public class FriendSummaryDto
{
    public int FriendshipId { get; set; }
    public int UserId { get; set; }
    public string Username { get; set; } = string.Empty;
    public string? Bio { get; set; }
    public string? AvatarUrl { get; set; }
    public string RankingVisibility { get; set; } = "FriendsOnly";
    public int MutualTitlesCount { get; set; }
    public int TotalTitlesCount { get; set; }
    public bool CanViewRanking { get; set; }
}
