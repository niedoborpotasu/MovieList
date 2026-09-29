namespace backend.DTOs;

using System.Text.Json.Serialization;

public class TmdbGenreResponseDto
{
    [JsonPropertyName("genres")]
    public List<TmdbGenreDto> Genres { get; set; } = new();
}
