namespace backend.DTOs;

public class FriendRequestDto
{
    public int FriendshipId { get; set; }
    public int UserId { get; set; }
    public string Username { get; set; } = string.Empty;
    public string? Bio { get; set; }
    public string? AvatarUrl { get; set; }
    public string Direction { get; set; } = "Incoming";
    public DateTime CreatedAt { get; set; }
}
