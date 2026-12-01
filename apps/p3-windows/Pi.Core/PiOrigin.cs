// The Pi's origin, which the window trusts: the bridge takes messages only from it (HostBridge), and only its pages
// stay in the window (PageNavigation). Compared as WebView2 and the page see it: scheme, host and port.
namespace Pi.Core;

/// <summary>The Pi's origin: which addresses are on it, and how a page writes it.</summary>
public static class PiOrigin
{
	/// <summary>
	/// Whether <paramref name="uri"/> is on the Pi at <paramref name="origin"/>: the same scheme, host and port, a
	/// default port written or not (false before the app signed in: no origin).
	/// </summary>
	public static bool Contains(string uri, Uri? origin) =>
		origin is not null && Uri.TryCreate(uri, UriKind.Absolute, out var address) &&
		Uri.Compare(
			address, origin, UriComponents.SchemeAndServer, UriFormat.Unescaped, StringComparison.OrdinalIgnoreCase) == 0;

	/// <summary>
	/// <paramref name="origin"/> as <c>location.origin</c> writes it: scheme, host, and the port unless it is the
	/// default.
	/// </summary>
	public static string Text(Uri origin) => origin.GetComponents(UriComponents.SchemeAndServer, UriFormat.UriEscaped);
}
