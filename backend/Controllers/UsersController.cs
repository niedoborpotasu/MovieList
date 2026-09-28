namespace backend.Controllers;

using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.AspNetCore.Identity;
using backend.Data;
using backend.Models;
using backend.DTOs;
using backend.Services;

[ApiController]
[Route("api/[controller]")]
public class UsersController : ControllerBase
{
    private readonly AppDbContext _context;
    private readonly PasswordHasher<User> _passwordHasher;
    private readonly PhotoService _photoService;

    public UsersController(AppDbContext context, PhotoService photoService)
    {
        _context = context;
        _passwordHasher = new PasswordHasher<User>();
        _photoService = photoService;
    }

    [HttpGet]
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
                CreatedAt = u.CreatedAt
            })
            .ToListAsync();

        return Ok(users);
    }

    [HttpGet("{id}")]
    public async Task<ActionResult<UserDto>> GetUser(int id)
    {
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
    public async Task<ActionResult<UserDto>> CreateUser([FromBody] CreateUserDto dto)
    {
        var passwordError = ValidatePassword(dto.Password);
        if (passwordError != null)
        {
            return BadRequest(passwordError);
        }

        var emailExists = await _context.Users.AnyAsync(u => u.Email == dto.Email);
        if (emailExists)
        {
            return BadRequest("Email is already registered.");
        }

        var usernameExists = await _context.Users.AnyAsync(u => u.Username == dto.Username);
        if (usernameExists)
        {
            return BadRequest("Username is already taken.");
        }

        var user = new User
        {
            Username = dto.Username,
            Email = dto.Email,
            CreatedAt = DateTime.UtcNow
        };

        user.PasswordHash = _passwordHasher.HashPassword(user, dto.Password);

        _context.Users.Add(user);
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
            CreatedAt = user.CreatedAt
        };

        return CreatedAtAction(nameof(GetUser), new { id = user.Id }, result);
    }

    [HttpPut("{id}")]
    public async Task<ActionResult<UserDto>> UpdateUser(int id, [FromBody] UpdateUserDto dto)
    {
        var user = await _context.Users.FindAsync(id);
        if (user == null)
        {
            return NotFound("User not found.");
        }

        if (!string.IsNullOrWhiteSpace(dto.Username) && dto.Username != user.Username)
        {
            var usernameExists = await _context.Users.AnyAsync(u => u.Id != id && u.Username == dto.Username);
            if (usernameExists)
            {
                return BadRequest("Username is already taken.");
            }
            user.Username = dto.Username.Trim();
        }

        if (!string.IsNullOrWhiteSpace(dto.Email) && dto.Email != user.Email)
        {
            var emailExists = await _context.Users.AnyAsync(u => u.Id != id && u.Email == dto.Email);
            if (emailExists)
            {
                return BadRequest("Email is already registered.");
            }
            user.Email = dto.Email.Trim();
        }

        if (dto.Bio != null)
        {
            user.Bio = dto.Bio.Trim();
        }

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
            CreatedAt = user.CreatedAt
        };

        return Ok(result);
    }

    [HttpPost("{id}/avatar")]
    public async Task<ActionResult<UserDto>> UploadAvatar(int id, IFormFile file)
    {
        if (file == null || file.Length == 0)
        {
            return BadRequest("No file was uploaded.");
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
            CreatedAt = user.CreatedAt
        };

        return Ok(result);
    }

    [HttpPost("{id}/banner")]
    public async Task<ActionResult<UserDto>> UploadBanner(int id, IFormFile file)
    {
        if (file == null || file.Length == 0)
        {
            return BadRequest("No file was uploaded.");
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