namespace backend.DTOs;

public class UserDto
{
    public int Id { get; set; }
    public string Username { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    public bool IsAdmin { get; set; }
    public string? Bio { get; set; }
    public string? AvatarUrl { get; set; }
    public string? BannerUrl { get; set; }
    public string RankingVisibility { get; set; } = "FriendsOnly";
    public string FriendsListVisibility { get; set; } = "FriendsOnly";
    public bool IsDiscoverable { get; set; } = true;
    public DateTime CreatedAt { get; set; }
}
