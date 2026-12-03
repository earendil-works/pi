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
	/// default port written or not (false before the app signed in: no origin).
	/// </summary>
	public static bool Contains(string uri, Uri? origin) =>
		origin is not null && Uri.TryCreate(uri, UriKind.Absolute, out var address) &&
		string.Equals(address.Scheme, origin.Scheme, StringComparison.OrdinalIgnoreCase) &&
		string.Equals(address.IdnHost, origin.IdnHost, StringComparison.OrdinalIgnoreCase) &&
		address.Port == origin.Port;

	/// <summary>
	/// <paramref name="origin"/> as <c>location.origin</c> writes it: scheme, host (its ASCII form), and the port unless
	/// it is the default.
	/// </summary>
	public static string Text(Uri origin) =>
		$"{origin.Scheme}://{Host(origin)}{(origin.IsDefaultPort ? "" : $":{origin.Port}")}";

	/// <summary>
	/// <paramref name="origin"/>'s host as an address writes it: in its ASCII form, an IPv6 literal in its brackets
	/// (which IdnHost drops).
	/// </summary>
	static string Host(Uri origin) => origin.HostNameType == UriHostNameType.IPv6 ? origin.Host : origin.IdnHost;
}
