// The stand-in for the channel to a Pi until the channel to a remote Pi takes its place (ERNDL-1227; the owner's
// decisions on ERNDL-1085): it answers the stand-in page the app carries (`StandIn/`: the host bridge's shared
// stand-in, `stand-in.html` with `stand-in.js`, ERNDL-1474, section 8) as the Pi, served from the app's folder through
// WebView2 under a host name of its own (`Prepare`, which the window gives each web view to prepare it with), as a Pi
// serves its page: its script by that name, the page for any other path (a route of the page's own, such as the
// stand-in's `/stand-in/next`, which a reload loads; a folder mapping serves files only, and there the window signed in
// again and lost the route, measured), and that page as the owner link, a new one at each sign-in as p4's are
// (`?sign-in=`, which the UI tests read). Its key is that folder's real path in upper case, as a Pi on this PC's would
// be its data directory's. It is not a test mode: it is the only Pi the skeleton has.
using Microsoft.Web.WebView2.Core;
using Pi.Core;

namespace Pi;

/// <summary>The stand-in Pi: the page in the app's <c>StandIn</c> folder.</summary>
sealed class StandInChannel : IPiChannel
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

	/// <summary>How many owner links it gave.</summary>
	int links;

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
			args.Response = Serve(core.Environment, new Uri(args.Request.Uri), page, script);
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
		return environment.CreateWebResourceResponse(
			new MemoryStream(isScript ? script : page, writable: false).AsRandomAccessStream(), 200, "OK",
			$"Content-Type: {(isScript ? "text/javascript" : "text/html")}; charset=utf-8");
	}

	/// <inheritdoc/>
	public Task<PiConnection> ConnectAsync(CancellationToken cancellation) =>
		Task.FromResult(new PiConnection(Origin, new Uri(Origin, $"{Page}?sign-in={++links}")));
}
