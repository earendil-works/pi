// The stand-in for the channel to a Pi until the channel to a remote Pi takes its place (ERNDL-1227; the owner's
// decisions on ERNDL-1085): it answers the stand-in page the app carries (`StandIn/`: the host bridge's shared
// stand-in, `stand-in.html` with `stand-in.js`, ERNDL-1474, section 8) as the Pi, served from the app's folder through
// WebView2 under a host name of its own (`Prepare`, which the window gives each web view to prepare it with), as a Pi
// serves its page: its script by that name, and the page for any other path (a route of the page's own, such as the
// stand-in's `/stand-in/next`, which a reload loads; a folder mapping serves files only, and there the window signed in
// again and lost the route, measured). And it signs in as p4 does (PageSignIn): a one-time owner link at each ask, in
// p4's form (`/_p4/sign-in/owner/#<token>`, a fresh one making the one before unusable), whose token posted to
// `/_p4/sign-in/owner/` gives a sign-in (`stand-in-<run>-<n>`, which the UI tests read from the page's storage), and
// `/_p4/signed-in` accepts the sign-ins it gave (200 with `null`) and answers anything else 401 with a text (GET only;
// any other method 404). Its sign-ins live in memory: one an earlier run kept is refused, and the window redeems a
// fresh link. Its key is the folder's real path in upper case, as a Pi on this PC's would be its data directory's. It
// is not a test mode: it is the only Pi the skeleton has.
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.Web.WebView2.Core;
using Pi.Core;

namespace Pi;

/// <summary>The stand-in Pi: the page in the app's <c>StandIn</c> folder.</summary>
sealed partial class StandInChannel : IPiChannel
{
	/// <summary>The stand-in's origin: a name under <c>.example</c>, which no real site has.</summary>
	static readonly Uri Origin = new("https://pi-stand-in.example");

	/// <summary>
	/// The folder the stand-in's page is in, by its real path: resolved once, for the key and the folder WebView2 serves
	/// alike, so a link changed meanwhile cannot serve another folder's page in this one's profile.
	/// </summary>
	static readonly string Folder = PiDataDirectory.RealPath(Path.Combine(AppContext.BaseDirectory, "StandIn"));

	/// <summary>The key, from the folder as resolved once.</summary>
	static readonly string ProfileKey = PiDataDirectory.Key(Folder);

	/// <summary>This run's mark in the sign-ins it gives, so none is taken for an earlier run's.</summary>
	static readonly string Run = Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(4));

	/// <summary>The token of the owner link given last, until it is used.</summary>
	string? ownerToken;

	/// <summary>The sign-ins it gave in this run.</summary>
	readonly HashSet<string> signIns = [];

	/// <inheritdoc/>
	public string Key => ProfileKey;

	/// <summary>
	/// Serves the stand-in's page to <paramref name="core"/>, from the app's folder: its two small files read now, for
	/// this web view, and answered from memory (no file opened in WebView2's handler, no stream left to the collector).
	/// </summary>
	public void Prepare(CoreWebView2 core)
	{
		byte[] page = File.ReadAllBytes(Path.Combine(Folder, Page));
		byte[] script = File.ReadAllBytes(Path.Combine(Folder, Script));
		core.AddWebResourceRequestedFilter(
			$"{Origin.GetLeftPart(UriPartial.Authority)}/*", CoreWebView2WebResourceContext.All);
		core.WebResourceRequested += (_, args) =>
		{
			var request = args.Request;
			var address = new Uri(request.Uri);
			string path = address.AbsolutePath;
			if (request.Method == "POST" && path == PageSignIn.OwnerPath)
				Unawaited.Run(RedeemAsync(core, args), App.End);
			else if (path == PageSignIn.Path && request.Method != "GET")
				// p4 routes GET there (and HEAD as GET); the stand-in answers GET alone, and never the page, whose 200 a
				// check would take for a valid sign-in.
				args.Response = Answer(core.Environment, 404, "Not Found", "text/plain", "Not Found"u8.ToArray());
			else if (path == PageSignIn.Path)
				// GetHeader throws for a header the request lacks.
				args.Response = SignedIn(core.Environment,
					request.Headers.Contains("Authorization") ? request.Headers.GetHeader("Authorization") : null);
			else
				args.Response = Serve(core.Environment, address, page, script);
		};
	}

	/// <summary>The stand-in's page.</summary>
	const string Page = "stand-in.html";

	/// <summary>The stand-in's script, which its page loads relative to where it is.</summary>
	const string Script = "stand-in.js";

	/// <summary>
	/// The stand-in's answer to <paramref name="request"/>: its <paramref name="script"/> for a last segment
	/// <c>stand-in.js</c> (also relative to a route), its <paramref name="page"/> for anything else. Nothing of the
	/// request reaches a path (a segment such as <c>C:x</c> is a rooted path on Windows).
	/// </summary>
	static CoreWebView2WebResourceResponse Serve(
		CoreWebView2Environment environment, Uri request, byte[] page, byte[] script)
	{
		bool isScript = request.Segments[^1] == Script;
		return Answer(environment, 200, "OK", isScript ? "text/javascript" : "text/html", isScript ? script : page);
	}

	/// <summary>
	/// p4's <c>/_p4/signed-in</c> for a request with <paramref name="authorization"/>: 200 with <c>null</c> for a
	/// sign-in the stand-in gave as <c>Bearer</c> (read as p4 reads it: the scheme in any case), else 401 with a text,
	/// as p4 answers it.
	/// </summary>
	CoreWebView2WebResourceResponse SignedIn(CoreWebView2Environment environment, string? authorization) =>
		authorization is { } header && Bearer().Match(header) is { Success: true } bearer &&
		signIns.Contains(bearer.Groups[1].Value)
			? Answer(environment, 200, "OK", "application/json", "null"u8.ToArray())
			: Answer(environment, 401, "Unauthorized", "text/plain", "Unauthorized"u8.ToArray());

	/// <summary>A bearer token as p4 reads one (<c>sign-ins.ts</c>, <c>requestToken</c>).</summary>
	[GeneratedRegex(@"^Bearer\s+(\S+)$", RegexOptions.IgnoreCase)]
	private static partial Regex Bearer();

	/// <summary>
	/// p4's owner route for the post <paramref name="args"/> carries: the token of the owner link given last (used up)
	/// gets a new sign-in, <c>{ token, open: "/" }</c>, anything else 403. The body is read asynchronously, under a
	/// deferral, which is completed whatever happens.
	/// </summary>
	async Task RedeemAsync(CoreWebView2 core, CoreWebView2WebResourceRequestedEventArgs args)
	{
		Windows.Foundation.Deferral? deferral = null;
		try
		{
			deferral = args.GetDeferral();
			string? token = await PostedTokenAsync(args.Request);
			args.Response = token is not null && token == ownerToken
				? NewSignIn(core.Environment)
				: Answer(core.Environment, 403, "Forbidden", "text/plain", "Forbidden"u8.ToArray());
		}
		catch (Exception)
		{
			// The web view went away (its browser ended, the window closed), before or while the body was read: nobody
			// waits for the answer, and the app goes on.
		}
		finally
		{
			if (deferral is not null) Complete(deferral);
		}
	}

	/// <summary>The owner link given last used up: a new sign-in, as p4's owner route answers it.</summary>
	CoreWebView2WebResourceResponse NewSignIn(CoreWebView2Environment environment)
	{
		ownerToken = null;
		string signIn = $"stand-in-{Run}-{signIns.Count + 1}";
		signIns.Add(signIn);
		return Answer(environment, 200, "OK", "application/json",
			Encoding.UTF8.GetBytes($$"""{"token":"{{signIn}}","open":"/"}"""));
	}

	/// <summary>Completes <paramref name="deferral"/>; one whose web view went away is nobody's any more.</summary>
	static void Complete(Windows.Foundation.Deferral deferral)
	{
		try
		{
			deferral.Complete();
		}
		catch (Exception)
		{
			// The web view went away meanwhile.
		}
	}

	/// <summary>The most of a body the stand-in reads, as p4 reads a request's JSON: 1 MiB.</summary>
	const int MaxBody = 1 << 20;

	/// <summary>
	/// The token <paramref name="request"/> posts (<c>{ "token": "..." }</c>); none for anything else, a body larger
	/// than p4 reads (<see cref="MaxBody"/>) or one that could not be read among it.
	/// </summary>
	static async Task<string?> PostedTokenAsync(CoreWebView2WebResourceRequest request)
	{
		try
		{
			if (request.Content is not { } content) return null;
			using var body = content.AsStreamForRead();
			// One byte past the limit tells a body that is too large, whatever it claims its length is.
			byte[] buffer = new byte[MaxBody + 1];
			int read = 0;
			while (read < buffer.Length && await body.ReadAsync(buffer.AsMemory(read)) is var got and > 0) read += got;
			if (read > MaxBody) return null;
			using var json = JsonDocument.Parse(buffer.AsMemory(0, read));
			return json.RootElement.ValueKind == JsonValueKind.Object &&
				json.RootElement.TryGetProperty("token", out var posted) && posted.ValueKind == JsonValueKind.String
				? posted.GetString()
				: null;
		}
		catch (Exception)
		{
			// A trust boundary: whatever the page posted (not JSON, a lone surrogate), or a body the request lost (the web
			// view gone): refused, as p4 refuses a body without a token.
			return null;
		}
	}

	/// <summary>An answer with <paramref name="status"/>, of <paramref name="type"/>, from memory.</summary>
	static CoreWebView2WebResourceResponse Answer(
		CoreWebView2Environment environment, int status, string reason, string type, byte[] body) =>
		environment.CreateWebResourceResponse(
			new MemoryStream(body, writable: false).AsRandomAccessStream(), status, reason,
			$"Content-Type: {type}; charset=utf-8");

	/// <inheritdoc/>
	public Task<Uri> ConnectAsync(CancellationToken cancellation) => Task.FromResult(Origin);

	/// <inheritdoc/>
	public Task<Uri> OwnerLinkAsync(CancellationToken cancellation)
	{
		ownerToken = Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(16));
		return Task.FromResult(new Uri(Origin, $"{PageSignIn.OwnerPath}#{ownerToken}"));
	}
}
