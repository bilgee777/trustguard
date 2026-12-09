using System.Net;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using TrustGuard.Api.Ai;

namespace TrustGuard.Api.Tests;

[Collection(ApiCollection.Name)]
public class AiReviewEndpointTests(ApiFixture api)
{
    private const string Scam = "URGENT: verify your account at http://paypa1-login.top now. Questions: ayse.demir@example.com, card 4111 1111 1111 1111";

    private sealed class FakeReviewer : IAiReviewer
    {
        public bool IsAvailable => true;

        public List<AiReviewInput> Calls { get; } = [];

        public Func<AiReview>? Behavior { get; set; }

        public Task<AiReview> ReviewAsync(AiReviewInput input, CancellationToken ct)
        {
            Calls.Add(input);
            return Task.FromResult(Behavior?.Invoke() ?? new AiReview(AiVerdict.LikelyScam, "Looks like phishing.", ["Brand lookalike"], "Do not click."));
        }
    }

    private sealed class ThrowingReviewer(AiReviewException error) : IAiReviewer
    {
        public bool IsAvailable => true;

        public Task<AiReview> ReviewAsync(AiReviewInput input, CancellationToken ct) => throw error;
    }

    private WebApplicationFactory<Program> With(IAiReviewer reviewer, int? reviewsPerHour = null) =>
        api.WithWebHostBuilder(builder =>
        {
            if (reviewsPerHour is { } limit) builder.UseSetting("Security:ReviewsPerHour", limit.ToString(System.Globalization.CultureInfo.InvariantCulture));
            builder.ConfigureTestServices(services =>
            {
                services.RemoveAll<IAiReviewer>();
                services.AddSingleton(reviewer);
            });
        });

    [Fact]
    public async Task IsOffByDefaultAndSaysSo()
    {
        var session = await api.NewSession().RegisteredAsync();

        var status = await TestSession.JsonAsync(await session.GetAsync("/api/ai/status"));
        var response = await session.PostAsync("/api/analyses/review", new { contentType = "sms", text = Scam });

        Assert.False(status.GetProperty("available").GetBoolean());
        Assert.Equal(HttpStatusCode.ServiceUnavailable, response.StatusCode);
        Assert.Equal("ai_unavailable", (await TestSession.JsonAsync(response)).GetProperty("code").GetString());
    }

    [Fact]
    public async Task StatusReportsAnEnabledProvider()
    {
        using var factory = With(new FakeReviewer());
        var status = await TestSession.JsonAsync(await api.NewSession(factory).GetAsync("/api/ai/status"));
        Assert.True(status.GetProperty("available").GetBoolean());
    }

    [Fact]
    public async Task RequiresSignIn()
    {
        using var factory = With(new FakeReviewer());
        var response = await api.NewSession(factory).PostAsync("/api/analyses/review", new { contentType = "sms", text = Scam }, csrf: false);
        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task RequiresTheCsrfToken()
    {
        var reviewer = new FakeReviewer();
        using var factory = With(reviewer);
        var session = await api.NewSession(factory).RegisteredAsync();

        var response = await session.PostAsync("/api/analyses/review", new { contentType = "sms", text = Scam }, csrf: false);

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
        Assert.Empty(reviewer.Calls);
    }

    [Fact]
    public async Task OnlyTheMaskedTextReachesTheProvider()
    {
        var reviewer = new FakeReviewer();
        using var factory = With(reviewer);
        var session = await api.NewSession(factory).RegisteredAsync();

        var response = await session.PostAsync("/api/analyses/review", new { contentType = "sms", text = Scam });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var sent = Assert.Single(reviewer.Calls).MaskedText;
        Assert.DoesNotContain("ayse.demir", sent, StringComparison.Ordinal);
        Assert.DoesNotContain("4111", sent, StringComparison.Ordinal);
        Assert.Contains("paypa1-login.top", sent, StringComparison.Ordinal); // the link is the evidence; it stays
        var body = await TestSession.JsonAsync(response);
        Assert.Equal(sent, body.GetProperty("sentText").GetString());
        Assert.Equal("likely_scam", body.GetProperty("review").GetProperty("verdict").GetString());
        Assert.Equal("Brand lookalike", body.GetProperty("review").GetProperty("additionalSigns")[0].GetString());
    }

    [Fact]
    public async Task TheProviderSeesTheDeterministicResultOfTheMaskedText()
    {
        var reviewer = new FakeReviewer();
        using var factory = With(reviewer);
        var session = await api.NewSession(factory).RegisteredAsync();

        await session.PostAsync("/api/analyses/review", new { contentType = "sms", text = Scam });

        var call = Assert.Single(reviewer.Calls);
        Assert.True(call.Score >= 75);
        Assert.NotEmpty(call.FindingTitles);
    }

    [Fact]
    public async Task NothingIsStoredEvenWhenHistoryIsOn()
    {
        using var factory = With(new FakeReviewer());
        var session = await api.NewSession(factory).RegisteredAsync();
        await session.SetHistoryAsync("redacted_text");
        var before = await api.WithDbAsync(db => Task.FromResult(db.Analyses.Count()), factory);

        await session.PostAsync("/api/analyses/review", new { contentType = "sms", text = Scam });

        Assert.Equal(before, await api.WithDbAsync(db => Task.FromResult(db.Analyses.Count()), factory));
    }

    [Theory]
    [InlineData("", "sms")]
    [InlineData("   ", "sms")]
    [InlineData("two words", "url")]
    public async Task RejectsInputTheAnalysisEndpointWouldReject(string text, string contentType)
    {
        var reviewer = new FakeReviewer();
        using var factory = With(reviewer);
        var session = await api.NewSession(factory).RegisteredAsync();

        var response = await session.PostAsync("/api/analyses/review", new { contentType, text });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Empty(reviewer.Calls);
    }

    [Theory]
    [InlineData("ai_failed", HttpStatusCode.BadGateway)]
    [InlineData("ai_unreachable", HttpStatusCode.BadGateway)]
    [InlineData("ai_invalid_output", HttpStatusCode.BadGateway)]
    [InlineData("ai_timeout", HttpStatusCode.GatewayTimeout)]
    public async Task ProviderFailuresBecomeCodedProblemsWithoutInternals(string code, HttpStatusCode expected)
    {
        using var factory = With(new ThrowingReviewer(new AiReviewException(code, "The AI service could not complete the review.", new InvalidOperationException("secret internal detail"))));
        var session = await api.NewSession(factory).RegisteredAsync();

        var response = await session.PostAsync("/api/analyses/review", new { contentType = "sms", text = Scam });

        Assert.Equal(expected, response.StatusCode);
        var body = await response.Content.ReadAsStringAsync();
        Assert.Contains(code, body, StringComparison.Ordinal);
        Assert.DoesNotContain("secret internal detail", body, StringComparison.Ordinal);
    }

    [Fact]
    public async Task EachAccountHasAnHourlyBudget()
    {
        using var factory = With(new FakeReviewer(), reviewsPerHour: 2);
        var first = await api.NewSession(factory).RegisteredAsync();
        var second = await api.NewSession(factory).RegisteredAsync();

        Assert.Equal(HttpStatusCode.OK, (await first.PostAsync("/api/analyses/review", new { contentType = "sms", text = Scam })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await first.PostAsync("/api/analyses/review", new { contentType = "sms", text = Scam })).StatusCode);
        Assert.Equal(HttpStatusCode.TooManyRequests, (await first.PostAsync("/api/analyses/review", new { contentType = "sms", text = Scam })).StatusCode);

        // Another account is unaffected.
        Assert.Equal(HttpStatusCode.OK, (await second.PostAsync("/api/analyses/review", new { contentType = "sms", text = Scam })).StatusCode);
    }
}
