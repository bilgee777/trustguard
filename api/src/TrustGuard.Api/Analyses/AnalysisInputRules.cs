using TrustGuard.Engine;

namespace TrustGuard.Api.Analyses;

/// <summary>The input rules shared by every endpoint that analyzes a message, so they cannot drift apart.</summary>
public static class AnalysisInputRules
{
    /// <summary>Returns validation errors, or null when the input is acceptable.</summary>
    public static Dictionary<string, string[]>? Validate(ContentType? contentType, string? text)
    {
        if (string.IsNullOrWhiteSpace(text))
        {
            return new Dictionary<string, string[]> { ["text"] = ["Paste the message you want to check."] };
        }
        if (contentType == ContentType.Url && text.Trim().Any(char.IsWhiteSpace))
        {
            return new Dictionary<string, string[]> { ["text"] = ["Enter a single link without spaces. To check a whole message, choose another content type."] };
        }
        return null;
    }
}
