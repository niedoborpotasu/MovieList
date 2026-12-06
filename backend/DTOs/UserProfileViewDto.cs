namespace backend.DTOs;

public class UserProfileViewDto
{
    public int UserId { get; set; }
    public string Username { get; set; } = string.Empty;
    public string? Bio { get; set; }
    public string? AvatarUrl { get; set; }
    public string? BannerUrl { get; set; }
    public string RankingVisibility { get; set; } = "FriendsOnly";
    public string FriendsListVisibility { get; set; } = "FriendsOnly";
    public bool IsDiscoverable { get; set; } = true;
    public string RelationshipStatus { get; set; } = "None";
    public int? FriendshipId { get; set; }
    public bool IsOwnProfile { get; set; }
    public bool CanViewRanking { get; set; }
    public bool CanViewFriends { get; set; }
    public int TotalTitlesCount { get; set; }
    public int MutualTitlesCount { get; set; }
    public int FriendsCount { get; set; }
    public List<RankingItemDto> Ranking { get; set; } = new();
    public List<ProfileFriendDto> Friends { get; set; } = new();
}
