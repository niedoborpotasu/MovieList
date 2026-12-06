using System.Text.Json.Serialization;

namespace backend.DTOs;

public class TmdbCreatorDto
{
    [JsonPropertyName("id")]
    public int Id { get; set; }

    [JsonPropertyName("name")]
    public string Name { get; set; } = string.Empty;
}
