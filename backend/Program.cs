using System.Security.Claims;
using System.Text;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using backend.Data;
using backend.Config;
using backend.Services;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddControllers();
builder.Services.AddOpenApi();

var rawConnectionString = builder.Configuration.GetConnectionString("DefaultConnection")
    ?? throw new InvalidOperationException("Connection string 'DefaultConnection' is not configured.");

var sqliteConnectionBuilder = new SqliteConnectionStringBuilder(rawConnectionString);
if (!string.IsNullOrWhiteSpace(sqliteConnectionBuilder.DataSource)
    && sqliteConnectionBuilder.DataSource != ":memory:"
    && !Path.IsPathRooted(sqliteConnectionBuilder.DataSource))
{
    sqliteConnectionBuilder.DataSource = Path.Combine(
        builder.Environment.ContentRootPath,
        sqliteConnectionBuilder.DataSource);
}

builder.Services.AddDbContext<AppDbContext>(options =>
    options.UseSqlite(sqliteConnectionBuilder.ToString()));
builder.Services.Configure<TmdbConfig>(builder.Configuration.GetSection("Tmdb"));
builder.Services.AddMemoryCache();
builder.Services.AddHttpClient<TmdbService>(client =>
{
    client.Timeout = TimeSpan.FromSeconds(10);
});

builder.Services.Configure<CloudinarySettings>(builder.Configuration.GetSection("Cloudinary"));
builder.Services.AddScoped<PhotoService>();
builder.Services.AddScoped<RecommendationService>();

var jwtSection = builder.Configuration.GetSection("Jwt");
var jwtSettings = jwtSection.Get<JwtSettings>() ?? new JwtSettings();
if (string.IsNullOrWhiteSpace(jwtSettings.Key) || jwtSettings.Key.Length < 32)
{
    throw new InvalidOperationException("Jwt:Key must be configured and at least 32 characters long.");
}

builder.Services.Configure<JwtSettings>(jwtSection);
builder.Services.AddSingleton<TokenService>();

builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(options =>
    {
        options.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = true,
            ValidateAudience = true,
            ValidateLifetime = true,
            ValidateIssuerSigningKey = true,
            ValidIssuer = jwtSettings.Issuer,
            ValidAudience = jwtSettings.Audience,
            IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwtSettings.Key)),
            ClockSkew = TimeSpan.FromMinutes(1)
        };

        options.Events = new JwtBearerEvents
        {
            OnTokenValidated = async context =>
            {
                var userIdClaim = context.Principal?.FindFirstValue(ClaimTypes.NameIdentifier);
                if (!int.TryParse(userIdClaim, out var userId))
                {
                    context.Fail("Invalid user identifier.");
                    return;
                }

                var db = context.HttpContext.RequestServices.GetRequiredService<AppDbContext>();
                var user = await db.Users
                    .AsNoTracking()
                    .Select(u => new { u.Id, u.IsActive, u.IsAdmin })
                    .FirstOrDefaultAsync(u => u.Id == userId);

                if (user == null || !user.IsActive)
                {
                    context.Fail("Account is deactivated or does not exist.");
                    return;
                }

                var tokenClaimsAdmin = context.Principal?.IsInRole("Admin") == true;
                if (tokenClaimsAdmin && !user.IsAdmin)
                {
                    context.Fail("Admin privileges have been revoked.");
                    return;
                }

                if (!tokenClaimsAdmin && user.IsAdmin && context.Principal?.Identity is ClaimsIdentity identity)
                {
                    identity.AddClaim(new Claim(ClaimTypes.Role, "Admin"));
                }
            }
        };
    });

var allowedOrigins = builder.Configuration
    .GetSection("Cors:AllowedOrigins")
    .Get<string[]>() ?? Array.Empty<string>();

builder.Services.AddCors(options =>
{
    options.AddPolicy("Frontend", policy =>
    {
        if (allowedOrigins.Length > 0)
        {
            policy.WithOrigins(allowedOrigins)
                  .AllowAnyMethod()
                  .AllowAnyHeader();
        }
    });
});
var app = builder.Build();

using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    db.Database.Migrate();

    var adminEmails = builder.Configuration
        .GetSection("Admin:Emails")
        .Get<string[]>() ?? Array.Empty<string>();

    var normalizedAdminEmails = adminEmails
        .Where(e => !string.IsNullOrWhiteSpace(e))
        .Select(e => e.Trim().ToLowerInvariant())
        .ToHashSet();

    if (normalizedAdminEmails.Count > 0)
    {
        var usersToPromote = db.Users
            .Where(u => !u.IsAdmin && normalizedAdminEmails.Contains(u.Email.ToLower()))
            .ToList();

        if (usersToPromote.Count > 0)
        {
            foreach (var adminUser in usersToPromote)
            {
                adminUser.IsAdmin = true;
            }
            db.SaveChanges();
        }
    }
}

if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
}

app.UseCors("Frontend");

app.UseAuthentication();
app.UseAuthorization();

app.MapControllers();

var allowedBannerExtensions = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
{
    ".jpg", ".jpeg", ".png", ".webp"
};

app.MapGet("/api/banners", (IWebHostEnvironment env) =>
{
    var bannersDir = Path.GetFullPath(Path.Combine(env.ContentRootPath, "..", "frontend", "img", "banners"));
    if (!Directory.Exists(bannersDir))
    {
        return Results.Ok(Array.Empty<string>());
    }

    var banners = Directory.EnumerateFiles(bannersDir)
        .Where(file => allowedBannerExtensions.Contains(Path.GetExtension(file)))
        .Select(Path.GetFileName)
        .Where(name => !string.IsNullOrWhiteSpace(name))
        .OrderBy(name => name, StringComparer.OrdinalIgnoreCase)
        .Select(name => $"img/banners/{Uri.EscapeDataString(name!)}")
        .ToList();

    return Results.Ok(banners);
});

app.Run();
