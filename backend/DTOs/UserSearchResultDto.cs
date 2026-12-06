namespace backend.DTOs;

public class UserSearchResultDto
{
    public int UserId { get; set; }
    public string Username { get; set; } = string.Empty;
    public string? Bio { get; set; }
    public string? AvatarUrl { get; set; }
    public string RankingVisibility { get; set; } = "FriendsOnly";
    public string RelationshipStatus { get; set; } = "None";
    public int? FriendshipId { get; set; }
    public int MutualTitlesCount { get; set; }
    public bool CanViewRanking { get; set; }
}
