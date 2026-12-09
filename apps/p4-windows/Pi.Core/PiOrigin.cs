// The Pi's origin, which the window trusts: the bridge takes messages only from it (HostBridge), and only its pages
// stay in the window (PageNavigation). Compared as WebView2 and the page see it: scheme, host and port, the host in its
// ASCII form (a host with other letters as punycode, as WebView2 reports addresses and `location.origin` writes it,
// whichever form the channel answered).
namespace Pi.Core;

/// <summary>The Pi's origin: which addresses are on it, and how a page writes it.</summary>
public static class PiOrigin
{
	/// <summary>
	/// Whether <paramref name="uri"/> is on the Pi at <paramref name="origin"/>: the same scheme, host and port, a
	/// default port written or not (false with no origin: before the channel answered, or for the bridge while the
	/// window is not signed in).
	/// </summary>
	public static bool Contains(string uri, Uri? origin) =>
		origin is not null && Uri.TryCreate(uri, UriKind.Absolute, out var address) &&
		string.Equals(address.Scheme, origin.Scheme, StringComparison.OrdinalIgnoreCase) &&
		string.Equals(address.IdnHost, origin.IdnHost, StringComparison.OrdinalIgnoreCase) &&
		address.Port == origin.Port;

	/// <summary>
	/// The path, query and fragment of <paramref name="address"/> (an absolute address, which WebView2 always writes
	/// with a path) as written: never put through <see cref="Uri"/>, which decodes escapes in its own way, so a route
	/// the window keeps or compares is the one the page and the browser have.
	/// </summary>
	public static string Route(string address)
	{
		int end = address.IndexOfAny(['/', '?', '#'], address.IndexOf("://", StringComparison.Ordinal) + 3);
		return end < 0 ? "/" : address[end] == '/' ? address[end..] : "/" + address[end..];
	}

	/// <summary>
	/// The path of <paramref name="address"/> as written (<see cref="Route"/> without its query and fragment).
	/// </summary>
	public static string Path(string address)
	{
		string route = Route(address);
		int end = route.IndexOfAny(['?', '#']);
		return end < 0 ? route : route[..end];
	}

	/// <summary>
	/// <paramref name="origin"/> as <c>location.origin</c> writes it: scheme, host (its ASCII form), and the port unless
	/// it is the default.
	/// </summary>
	public static string Text(Uri origin)
	{
		// An IPv6 literal in its brackets, which IdnHost drops; any other host in its ASCII form.
		string host = origin.HostNameType == UriHostNameType.IPv6 ? origin.Host : origin.IdnHost;
		return $"{origin.Scheme}://{host}{(origin.IsDefaultPort ? "" : $":{origin.Port}")}";
	}
}
