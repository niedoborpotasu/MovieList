using System.Security.Claims;
using backend.DTOs;
using backend.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace backend.Controllers;

[ApiController]
[Route("api/[controller]")]
[Authorize]
public class RecommendationsController : ControllerBase
{
    private readonly RecommendationService _recommendationService;

    public RecommendationsController(RecommendationService recommendationService)
    {
        _recommendationService = recommendationService;
    }

    [HttpGet]
    public async Task<ActionResult<RecommendationResponseDto>> GetRecommendations(
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 10,
        [FromQuery] bool refresh = false)
    {
        var userIdClaim = User.FindFirstValue(ClaimTypes.NameIdentifier);
        if (!int.TryParse(userIdClaim, out var currentUserId))
        {
            return Unauthorized();
        }

        var response = await _recommendationService.GetRecommendationsForUserAsync(currentUserId, page, pageSize, refresh);
        return Ok(response);
    }

    [HttpPost("group")]
    public async Task<ActionResult<RecommendationResponseDto>> GetGroupRecommendations(
        [FromBody] GroupRecommendationRequestDto request)
    {
        var userIdClaim = User.FindFirstValue(ClaimTypes.NameIdentifier);
        if (!int.TryParse(userIdClaim, out var currentUserId))
        {
            return Unauthorized();
        }

        var friendIds = (request.FriendIds ?? new List<int>())
            .Where(id => id > 0 && id != currentUserId)
            .Distinct()
            .ToList();

        if (friendIds.Count == 0)
        {
            return BadRequest("Select at least one friend for group recommendations.");
        }

        if (friendIds.Count > 10)
        {
            return BadRequest("You can select up to 10 friends at a time.");
        }

        try
        {
            var response = await _recommendationService.GetGroupRecommendationsAsync(currentUserId, request);
            return Ok(response);
        }
        catch (InvalidOperationException ex)
        {
            return BadRequest(ex.Message);
        }
    }
}
