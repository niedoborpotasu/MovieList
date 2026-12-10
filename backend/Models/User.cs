namespace backend.Models;

public class User
{
    public int Id { get; set; }
    public string Username { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    public string PasswordHash { get; set; } = string.Empty;
    public bool IsAdmin { get; set; }
    public bool IsActive { get; set; } = true;
    public string? Bio { get; set; }
    public string? AvatarUrl { get; set; }
    public string? BannerUrl { get; set; }
    public RankingVisibility RankingVisibility { get; set; } = RankingVisibility.FriendsOnly;
    public FriendsListVisibility FriendsListVisibility { get; set; } = FriendsListVisibility.FriendsOnly;
    public bool IsDiscoverable { get; set; } = true;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}
