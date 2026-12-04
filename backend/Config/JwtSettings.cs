namespace backend.Config;

public class JwtSettings
{
    public string Key { get; set; } = string.Empty;
    public string Issuer { get; set; } = "MovieListApi";
    public string Audience { get; set; } = "MovieListClient";
    public int ExpirationMinutes { get; set; } = 480;
}
