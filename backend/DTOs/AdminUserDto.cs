namespace backend.DTOs;

public class AdminUserDto
{
    public int Id { get; set; }
    public string Username { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    public bool IsAdmin { get; set; }
    public bool IsRootAdmin { get; set; }
    public bool IsActive { get; set; } = true;
    public string? AvatarUrl { get; set; }
    public string RankingVisibility { get; set; } = "FriendsOnly";
    public bool IsDiscoverable { get; set; } = true;
    public int RankingCount { get; set; }
    public int FriendsCount { get; set; }
    public DateTime CreatedAt { get; set; }
}
