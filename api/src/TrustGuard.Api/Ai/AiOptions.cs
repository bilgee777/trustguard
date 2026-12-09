using System.ComponentModel.DataAnnotations;
using Microsoft.Extensions.Options;

namespace TrustGuard.Api.Ai;

public enum AiProvider
{
    /// <summary>No AI. The default: the app works fully without any key or external service.</summary>
    None,

    /// <summary>Azure OpenAI chat deployment (api-key header, deployment name in the URL).</summary>
    AzureOpenAi,

    /// <summary>Any server that speaks the OpenAI chat completions protocol (OpenAI, Groq, Ollama, vLLM, ...).</summary>
    OpenAiCompatible,
}

public sealed class AiOptions
{
    public const string SectionName = "Ai";

    public AiProvider Provider { get; init; } = AiProvider.None;

    /// <summary>Azure: https://RESOURCE.openai.azure.com. OpenAI-compatible: the base URL including /v1.</summary>
    public string Endpoint { get; init; } = "";

    /// <summary>Azure: the deployment name. OpenAI-compatible: the model id.</summary>
    public string Model { get; init; } = "";

    /// <summary>Secret. Environment variable or secret store only, never a file in the repository.</summary>
    public string ApiKey { get; init; } = "";

    public string ApiVersion { get; init; } = "2024-10-21";

    [Range(1, 120)]
    public int TimeoutSeconds { get; init; } = 30;
}

/// <summary>Fails startup on a half-configured provider, instead of failing on the first user's request.</summary>
public sealed class AiOptionsValidator : IValidateOptions<AiOptions>
{
    public ValidateOptionsResult Validate(string? name, AiOptions options)
    {
        if (options.Provider == AiProvider.None) return ValidateOptionsResult.Success;

        var errors = new List<string>();
        if (!Uri.TryCreate(options.Endpoint, UriKind.Absolute, out var endpoint))
        {
            errors.Add("Ai:Endpoint must be an absolute URL.");
        }
        else if (endpoint.Scheme != Uri.UriSchemeHttps && !(endpoint.Scheme == Uri.UriSchemeHttp && endpoint.IsLoopback))
        {
            // The key and the message travel to this address: plain HTTP is acceptable only for a local model server.
            errors.Add("Ai:Endpoint must use https (http is allowed only for localhost).");
        }
        if (string.IsNullOrWhiteSpace(options.Model)) errors.Add("Ai:Model is required.");
        if (options.Provider == AiProvider.AzureOpenAi && string.IsNullOrWhiteSpace(options.ApiKey)) errors.Add("Ai:ApiKey is required for Azure OpenAI.");
        if (options.TimeoutSeconds is < 1 or > 120) errors.Add("Ai:TimeoutSeconds must be between 1 and 120.");
        return errors.Count == 0 ? ValidateOptionsResult.Success : ValidateOptionsResult.Fail(errors);
    }
}
