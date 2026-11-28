// The stand-in for p3's command channel until p3 runs on Windows (ERNDL-1059; the owner's decision on ERNDL-1085): it
// answers the stand-in page the app carries (`StandIn/`) as the Pi, served from the app's folder through WebView2 under a
// host name of its own, and that page as the owner link. It is not a test mode: it is the only Pi the skeleton has. p3's
// command channel (a named pipe) takes its place in `PageHost.ChannelFor`.
using Microsoft.Web.WebView2.Core;
using Pi.Core;

namespace Pi;

/// <summary>The stand-in Pi: the page in the app's <c>StandIn</c> folder.</summary>
sealed class StandInChannel : IPiChannel
{
	/// <summary>The stand-in's origin: a name under <c>.example</c>, which no real site has.</summary>
	static readonly Uri Origin = new("https://pi-stand-in.example");

	/// <summary>The stand-in, served to <paramref name="core"/> from the app's folder.</summary>
	public StandInChannel(CoreWebView2 core) =>
		core.SetVirtualHostNameToFolderMapping(
			Origin.Host, Path.Combine(AppContext.BaseDirectory, "StandIn"), CoreWebView2HostResourceAccessKind.DenyCors);

	/// <inheritdoc/>
	public Task<PiConnection> ConnectAsync(CancellationToken cancellation) =>
		Task.FromResult(new PiConnection(Origin, new Uri(Origin, "index.html")));
}
