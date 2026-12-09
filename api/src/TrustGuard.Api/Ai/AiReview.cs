using TrustGuard.Engine;

namespace TrustGuard.Api.Ai;

/// <summary>What the model is shown. The text is always the masked copy, never the original message.</summary>
public sealed record AiReviewInput(ContentType ContentType, string MaskedText, int Score, RiskLevel Level, IReadOnlyList<string> FindingTitles);

public enum AiVerdict
{
    LikelyScam,
    Suspicious,
    LikelyLegitimate,
    Unclear,
}

/// <summary>A second opinion. It sits beside the deterministic result and never changes its score.</summary>
public sealed record AiReview(AiVerdict Verdict, string Summary, IReadOnlyList<string> AdditionalSigns, string Advice);

/// <summary>Provider-independent: the endpoint depends on this, and each provider is an adapter behind it.</summary>
public interface IAiReviewer
{
    bool IsAvailable { get; }

    Task<AiReview> ReviewAsync(AiReviewInput input, CancellationToken ct);
}

/// <summary>A failure the caller can act on. The message is safe to show; provider details stay in the logs.</summary>
public sealed class AiReviewException : Exception
{
    public AiReviewException(string code, string message)
        : base(message) => Code = code;

    public AiReviewException(string code, string message, Exception inner)
        : base(message, inner) => Code = code;

    public AiReviewException()
        : this("ai_failed", "The AI review could not be completed.")
    {
    }

    public AiReviewException(string message)
        : this("ai_failed", message)
    {
    }

    public AiReviewException(string message, Exception inner)
        : this("ai_failed", message, inner)
    {
    }

    public string Code { get; } = "ai_failed";
}

public sealed class DisabledAiReviewer : IAiReviewer
{
    public bool IsAvailable => false;

    public Task<AiReview> ReviewAsync(AiReviewInput input, CancellationToken ct) =>
        throw new AiReviewException("ai_unavailable", "AI review is not enabled on this server.");
}
