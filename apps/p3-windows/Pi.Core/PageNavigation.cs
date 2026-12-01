// Where the page may go: the Pi's own pages stay in the window; a link to another site opens in the person's browser,
// as a browser would open it in another tab; anything else goes nowhere. A link for a new window never stays: the
// skeleton has one window, so a web address opens in the browser (the Pi's own too) and anything else, `about:blank`
// among it, goes nowhere. Frames inside the page are the page's business (its own content security policy decides) and
// never reach this decision: WebView2 asks the app about the top-level document only (`NavigationStarting`,
// `NewWindowRequested`). The rule is the macOS app's `PageNavigation.swift`, with one difference in how it is applied
// (`Pi/PageHost.cs`): another app opens only on a person's click, never on a page's script or a redirect (the macOS app
// opens it on any; told on ERNDL-1084, review round 1 of ERNDL-1085).
namespace Pi.Core;

/// <summary>What the window does with a navigation of its top-level document.</summary>
public enum Navigation
{
	/// <summary>The Pi's own page (or <c>about:</c>): the window loads it.</summary>
	Allow,

	/// <summary>Another site or a mail link: the person's default app opens it, the window stays.</summary>
	OpenOutside,

	/// <summary>Anything else (another scheme, an address that is none): nothing happens.</summary>
	Cancel,
}

/// <summary>The window's rule for navigations.</summary>
public static class PageNavigation
{
	/// <summary>
	/// What the window does with a navigation to <paramref name="uri"/> while it shows the Pi at
	/// <paramref name="origin"/> (none while signed out: then nothing but <c>about:</c> stays in the window).
	/// </summary>
	public static Navigation Decide(string uri, Uri? origin)
	{
		if (!Uri.TryCreate(uri, UriKind.Absolute, out var target)) return Navigation.Cancel;
		if (target.Scheme == "about" || PiOrigin.Contains(uri, origin)) return Navigation.Allow;
		return Outside(target);
	}

	/// <summary>What the window does with a link for a new window to <paramref name="uri"/>.</summary>
	public static Navigation DecideNewWindow(string uri) =>
		Uri.TryCreate(uri, UriKind.Absolute, out var target) ? Outside(target) : Navigation.Cancel;

	static Navigation Outside(Uri target) =>
		target.Scheme is "http" or "https" or "mailto" ? Navigation.OpenOutside : Navigation.Cancel;
}
