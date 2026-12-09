using System.ComponentModel.DataAnnotations;
using Microsoft.AspNetCore.Mvc;
using TrustGuard.Api.Analyses;
using TrustGuard.Engine;

namespace TrustGuard.Api.Ai;

public sealed class ReviewRequest
{
    [Required]
    public ContentType? ContentType { get; init; }

    [Required, StringLength(RiskEngine.MaxInputLength, MinimumLength = 1)]
    public string Text { get; init; } = "";
}

/// <summary>SentText is exactly what left this server, so the user can see what the AI was shown.</summary>
public sealed record AiReviewResponse(AiReview Review, string SentText);

public static class AiEndpoints
{
    public static IEndpointRouteBuilder MapAiEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api").WithTags("AI review");

        group.MapGet("/ai/status", ([FromServices] IAiReviewer reviewer) => Results.Ok(new { available = reviewer.IsAvailable }))
            .WithSummary("Whether AI review is enabled on this server.");

        group.MapPost("/analyses/review", async (ReviewRequest request, [FromServices] IAiReviewer reviewer, CancellationToken ct) =>
            {
                if (!reviewer.IsAvailable)
                {
                    return Results.Problem(statusCode: 503, title: "AI review is not enabled", detail: "AI review is not enabled on this server.", extensions: new Dictionary<string, object?> { ["code"] = "ai_unavailable" });
                }
                if (AnalysisInputRules.Validate(request.ContentType, request.Text) is { } errors) return Results.ValidationProblem(errors);

                // Privacy: the original text is masked here, on the server, before anything leaves it. The client
                // cannot opt out, and nothing is stored or logged: the review is returned and forgotten.
                var masked = Redactor.Redact(request.Text);
                var analysis = RiskEngine.Analyze(new AnalysisInput(request.ContentType!.Value, masked));
                var review = await reviewer.ReviewAsync(
                    new AiReviewInput(analysis.ContentType, masked, analysis.Score, analysis.Level, analysis.Findings.Select(f => f.Title).ToArray()), ct);
                return Results.Ok(new AiReviewResponse(review, masked));
            })
            .RequireAuthorization()
            .RequireRateLimiting("review")
            .WithSummary("Asks the configured AI for a second opinion on a message (masked copy only; signed-in users).");

        return app;
    }
}
