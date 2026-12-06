namespace backend.DTOs;

public class UpdateUserDto
{
    public string? Username { get; set; }
    public string? Bio { get; set; }
    public string? Email { get; set; }
    public string? RankingVisibility { get; set; }
    public string? FriendsListVisibility { get; set; }
    public bool? IsDiscoverable { get; set; }
}
