namespace backend.DTOs;

public class ProfileFriendDto
{
    public int UserId { get; set; }
    public string Username { get; set; } = string.Empty;
    public string? Bio { get; set; }
    public string? AvatarUrl { get; set; }
}
