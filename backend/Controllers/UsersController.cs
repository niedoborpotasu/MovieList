namespace backend.Controllers;

using System.ComponentModel.DataAnnotations;
using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.AspNetCore.Identity;
using backend.Data;
using backend.Models;
using backend.DTOs;
using backend.Services;

[ApiController]
[Route("api/[controller]")]
[Authorize]
public class UsersController : ControllerBase
{
    private readonly AppDbContext _context;
    private readonly PasswordHasher<User> _passwordHasher;
    private readonly PhotoService _photoService;
    private readonly TokenService _tokenService;

    public UsersController(AppDbContext context, PhotoService photoService, TokenService tokenService)
    {
        _context = context;
        _passwordHasher = new PasswordHasher<User>();
        _photoService = photoService;
        _tokenService = tokenService;
    }

    private bool CanAccessUser(int targetUserId)
    {
        if (User.IsInRole("Admin"))
        {
            return true;
        }

        var userIdClaim = User.FindFirstValue(ClaimTypes.NameIdentifier);
        return int.TryParse(userIdClaim, out var currentUserId) && currentUserId == targetUserId;
    }

    [HttpGet]
    [Authorize(Roles = "Admin")]
    public async Task<ActionResult<IEnumerable<UserDto>>> GetUsers()
    {
        var users = await _context.Users
            .Select(u => new UserDto
            {
                Id = u.Id,
                Username = u.Username,
                Email = u.Email,
                Bio = u.Bio,
                IsAdmin = u.IsAdmin,
                AvatarUrl = u.AvatarUrl,
                BannerUrl = u.BannerUrl,
                RankingVisibility = u.RankingVisibility.ToString(),
                FriendsListVisibility = u.FriendsListVisibility.ToString(),
                IsDiscoverable = u.IsDiscoverable,
                CreatedAt = u.CreatedAt
            })
            .ToListAsync();

        return Ok(users);
    }

    [HttpGet("{id}")]
    public async Task<ActionResult<UserDto>> GetUser(int id)
    {
        if (!CanAccessUser(id))
        {
            return Forbid();
        }

        var user = await _context.Users
            .Where(u => u.Id == id)
            .Select(u => new UserDto
            {
                Id = u.Id,
                Username = u.Username,
                Email = u.Email,
                Bio = u.Bio,
                IsAdmin = u.IsAdmin,
                AvatarUrl = u.AvatarUrl,
                BannerUrl = u.BannerUrl,
                RankingVisibility = u.RankingVisibility.ToString(),
                FriendsListVisibility = u.FriendsListVisibility.ToString(),
                IsDiscoverable = u.IsDiscoverable,
                CreatedAt = u.CreatedAt
            })
            .FirstOrDefaultAsync();

        if (user == null)
        {
            return NotFound();
        }

        return Ok(user);
    }

    [HttpPost]
    [AllowAnonymous]
    public async Task<ActionResult<AuthResponseDto>> CreateUser([FromBody] CreateUserDto dto)
    {
        var passwordError = ValidatePassword(dto.Password);
        if (passwordError != null)
        {
            return BadRequest(passwordError);
        }

        var trimmedEmail = dto.Email.Trim();
        var trimmedUsername = dto.Username.Trim();

        if (trimmedUsername.Length < MinUsernameLength || trimmedUsername.Length > MaxUsernameLength)
        {
            return BadRequest($"Username must be between {MinUsernameLength} and {MaxUsernameLength} characters.");
        }

        var emailExists = await _context.Users.AnyAsync(u => u.Email.ToLower() == trimmedEmail.ToLower());
        if (emailExists)
        {
            return BadRequest("Email is already registered.");
        }

        var usernameExists = await _context.Users.AnyAsync(u => u.Username.ToLower() == trimmedUsername.ToLower());
        if (usernameExists)
        {
            return BadRequest("Username is already taken.");
        }

        var user = new User
        {
            Username = trimmedUsername,
            Email = trimmedEmail,
            CreatedAt = DateTime.UtcNow
        };

        user.PasswordHash = _passwordHasher.HashPassword(user, dto.Password);

        _context.Users.Add(user);
        try
        {
            await _context.SaveChangesAsync();
        }
        catch (DbUpdateException)
        {
            return Conflict("Username or email is already taken.");
        }

        var result = new UserDto
        {
            Id = user.Id,
            Username = user.Username,
            Email = user.Email,
            Bio = user.Bio,
            IsAdmin = user.IsAdmin,
            AvatarUrl = user.AvatarUrl,
            BannerUrl = user.BannerUrl,
            RankingVisibility = user.RankingVisibility.ToString(),
            FriendsListVisibility = user.FriendsListVisibility.ToString(),
            IsDiscoverable = user.IsDiscoverable,
            CreatedAt = user.CreatedAt
        };

        var token = _tokenService.CreateToken(user);
        return CreatedAtAction(nameof(GetUser), new { id = user.Id }, new AuthResponseDto
        {
            Token = token,
            User = result
        });
    }

    private const int MinUsernameLength = 3;
    private const int MaxUsernameLength = 30;
    private const int MaxBioLength = 300;
    private const long MaxImageSizeBytes = 5 * 1024 * 1024;
    private static readonly HashSet<string> AllowedImageExtensions = new(StringComparer.OrdinalIgnoreCase)
    {
        ".jpg", ".jpeg", ".png", ".webp", ".gif"
    };
    private static readonly HashSet<string> AllowedImageContentTypes = new(StringComparer.OrdinalIgnoreCase)
    {
        "image/jpeg", "image/png", "image/webp", "image/gif"
    };

    private static string? ValidateImageFile(IFormFile? file)
    {
        if (file == null || file.Length == 0)
        {
            return "No file was uploaded.";
        }

        if (file.Length > MaxImageSizeBytes)
        {
            return "Image size cannot exceed 5 MB.";
        }

        var extension = Path.GetExtension(file.FileName);
        if (string.IsNullOrWhiteSpace(extension) || !AllowedImageExtensions.Contains(extension))
        {
            return "Unsupported image format. Allowed formats: JPG, PNG, WEBP, GIF.";
        }

        if (string.IsNullOrWhiteSpace(file.ContentType) || !AllowedImageContentTypes.Contains(file.ContentType))
        {
            return "Invalid file content type. Only image files are allowed.";
        }

        return null;
    }

    [HttpPut("{id}")]
    public async Task<ActionResult<UserDto>> UpdateUser(int id, [FromBody] UpdateUserDto dto)
    {
        if (!CanAccessUser(id))
        {
            return Forbid();
        }

        var user = await _context.Users.FindAsync(id);
        if (user == null)
        {
            return NotFound("User not found.");
        }

        if (!string.IsNullOrWhiteSpace(dto.Username))
        {
            var trimmedUsername = dto.Username.Trim();
            if (trimmedUsername.Length < MinUsernameLength || trimmedUsername.Length > MaxUsernameLength)
            {
                return BadRequest($"Username must be between {MinUsernameLength} and {MaxUsernameLength} characters.");
            }

            if (!trimmedUsername.Equals(user.Username, StringComparison.Ordinal))
            {
                var usernameExists = await _context.Users
                    .AnyAsync(u => u.Id != id && u.Username.ToLower() == trimmedUsername.ToLower());
                if (usernameExists)
                {
                    return BadRequest("Username is already taken.");
                }
                user.Username = trimmedUsername;
            }
        }

        if (!string.IsNullOrWhiteSpace(dto.Email))
        {
            var trimmedEmail = dto.Email.Trim();
            if (!new EmailAddressAttribute().IsValid(trimmedEmail))
            {
                return BadRequest("Invalid email address.");
            }

            if (!trimmedEmail.Equals(user.Email, StringComparison.Ordinal))
            {
                var emailExists = await _context.Users
                    .AnyAsync(u => u.Id != id && u.Email.ToLower() == trimmedEmail.ToLower());
                if (emailExists)
                {
                    return BadRequest("Email is already registered.");
                }
                user.Email = trimmedEmail;
            }
        }

        if (dto.Bio != null)
        {
            var trimmedBio = dto.Bio.Trim();
            if (trimmedBio.Length > MaxBioLength)
            {
                return BadRequest($"Bio cannot exceed {MaxBioLength} characters.");
            }
            user.Bio = trimmedBio;
        }

        if (!string.IsNullOrWhiteSpace(dto.RankingVisibility))
        {
            var normalizedVisibility = dto.RankingVisibility.Trim().ToLowerInvariant().Replace(" ", "").Replace("_", "").Replace("-", "");
            RankingVisibility? parsedVisibility = normalizedVisibility switch
            {
                "private" => RankingVisibility.Private,
                "friendsonly" or "friends" => RankingVisibility.FriendsOnly,
                "public" => RankingVisibility.Public,
                _ => null
            };

            if (parsedVisibility == null)
            {
                return BadRequest("Invalid ranking visibility. Allowed values: Private, FriendsOnly, Public.");
            }

            user.RankingVisibility = parsedVisibility.Value;
        }

        if (!string.IsNullOrWhiteSpace(dto.FriendsListVisibility))
        {
            var normalizedFriendsVis = dto.FriendsListVisibility.Trim().ToLowerInvariant().Replace(" ", "").Replace("_", "").Replace("-", "");
            FriendsListVisibility? parsedFriendsVis = normalizedFriendsVis switch
            {
                "private" => FriendsListVisibility.Private,
                "friendsonly" or "friends" => FriendsListVisibility.FriendsOnly,
                _ => null
            };

            if (parsedFriendsVis == null)
            {
                return BadRequest("Invalid friends list visibility. Allowed values: Private, FriendsOnly.");
            }

            user.FriendsListVisibility = parsedFriendsVis.Value;
        }

        if (dto.IsDiscoverable.HasValue)
        {
            user.IsDiscoverable = dto.IsDiscoverable.Value;
        }

        try
        {
            await _context.SaveChangesAsync();
        }
        catch (DbUpdateException)
        {
            return Conflict("Username or email is already taken.");
        }

        var result = new UserDto
        {
            Id = user.Id,
            Username = user.Username,
            Email = user.Email,
            Bio = user.Bio,
            IsAdmin = user.IsAdmin,
            AvatarUrl = user.AvatarUrl,
            BannerUrl = user.BannerUrl,
            RankingVisibility = user.RankingVisibility.ToString(),
            FriendsListVisibility = user.FriendsListVisibility.ToString(),
            IsDiscoverable = user.IsDiscoverable,
            CreatedAt = user.CreatedAt
        };

        return Ok(result);
    }

    [HttpPost("{id}/avatar")]
    public async Task<ActionResult<UserDto>> UploadAvatar(int id, IFormFile file)
    {
        if (!CanAccessUser(id))
        {
            return Forbid();
        }

        var fileError = ValidateImageFile(file);
        if (fileError != null)
        {
            return BadRequest(fileError);
        }

        var user = await _context.Users.FindAsync(id);
        if (user == null)
        {
            return NotFound("User not found.");
        }

        var uploadResult = await _photoService.UploadAvatarAsync(file);
        if (uploadResult.Error != null)
        {
            return BadRequest(uploadResult.Error.Message);
        }

        user.AvatarUrl = uploadResult.SecureUrl?.ToString();
        await _context.SaveChangesAsync();

        var result = new UserDto
        {
            Id = user.Id,
            Username = user.Username,
            Email = user.Email,
            Bio = user.Bio,
            IsAdmin = user.IsAdmin,
            AvatarUrl = user.AvatarUrl,
            BannerUrl = user.BannerUrl,
            RankingVisibility = user.RankingVisibility.ToString(),
            FriendsListVisibility = user.FriendsListVisibility.ToString(),
            IsDiscoverable = user.IsDiscoverable,
            CreatedAt = user.CreatedAt
        };

        return Ok(result);
    }

    [HttpPost("{id}/banner")]
    public async Task<ActionResult<UserDto>> UploadBanner(int id, IFormFile file)
    {
        if (!CanAccessUser(id))
        {
            return Forbid();
        }

        var fileError = ValidateImageFile(file);
        if (fileError != null)
        {
            return BadRequest(fileError);
        }

        var user = await _context.Users.FindAsync(id);
        if (user == null)
        {
            return NotFound("User not found.");
        }

        var uploadResult = await _photoService.UploadBannerAsync(file);
        if (uploadResult.Error != null)
        {
            return BadRequest(uploadResult.Error.Message);
        }

        user.BannerUrl = uploadResult.SecureUrl?.ToString();
        await _context.SaveChangesAsync();

        var result = new UserDto
        {
            Id = user.Id,
            Username = user.Username,
            Email = user.Email,
            Bio = user.Bio,
            IsAdmin = user.IsAdmin,
            AvatarUrl = user.AvatarUrl,
            BannerUrl = user.BannerUrl,
            RankingVisibility = user.RankingVisibility.ToString(),
            FriendsListVisibility = user.FriendsListVisibility.ToString(),
            IsDiscoverable = user.IsDiscoverable,
            CreatedAt = user.CreatedAt
        };

        return Ok(result);
    }

    private static string? ValidatePassword(string? password)
    {
        if (string.IsNullOrWhiteSpace(password))
        {
            return "Password is required.";
        }

        var missing = new List<string>();
        if (password.Length < 8)
        {
            missing.Add("at least 8 characters");
        }
        if (!password.Any(char.IsUpper))
        {
            missing.Add("at least 1 uppercase letter");
        }
        if (!password.Any(char.IsLower))
        {
            missing.Add("at least 1 lowercase letter");
        }
        if (!password.Any(char.IsDigit))
        {
            missing.Add("at least 1 number");
        }

        if (missing.Count == 0)
        {
            return null;
        }

        if (missing.Count == 1)
        {
            return $"Password must contain {missing[0]}.";
        }

        var last = missing[^1];
        var allExceptLast = string.Join(", ", missing.Take(missing.Count - 1));
        return $"Password must contain {allExceptLast} and {last}.";
    }
}