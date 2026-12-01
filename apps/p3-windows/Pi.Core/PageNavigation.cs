// Where the page may go: the Pi's own pages stay in the window; a link to another site a person follows opens in the
// person's browser, as a browser would open it in another tab; anything else goes nowhere. Only a person opens another
// app: a page's script that goes to another site, a redirect to one and a new window the page opens without a person's
// gesture open nothing. A link for a new window never stays: the skeleton has one window, so a web address a person
// follows opens in the browser (the Pi's own too) and anything else, `about:blank` among it, goes nowhere. Frames
// inside the page are the page's business (its own content security policy decides) and never reach this decision:
// WebView2 asks the app about the top-level document only (`NavigationStarting`, `NewWindowRequested`); an address of
// another app's scheme a frame goes to is never launched (`LaunchingExternalUriScheme`, `ExternalScheme`).
namespace Pi.Core;

/// <summary>What the window does with a navigation of its top-level document.</summary>
public abstract record Navigation
{
	/// <summary>The Pi's own page (or <c>about:</c>): the window loads it.</summary>
	public sealed record Allow : Navigation;

	/// <summary>Nothing happens: the window stays where it is and opens nothing.</summary>
	public sealed record Cancel : Navigation;

	/// <summary>The window stays and the person's default app opens <paramref name="Address"/>.</summary>
	public sealed record OpenOutside(Uri Address) : Navigation;
}

/// <summary>Who started a navigation, as WebView2 tells it.</summary>
/// <param name="UserInitiated">A person's gesture started it (a click, a key), not a page's script alone.</param>
/// <param name="Redirected">A redirect of a navigation under way: the server, not a person, chose the address.</param>
public readonly record struct NavigationCause(bool UserInitiated, bool Redirected);

/// <summary>The window's rule for navigations.</summary>
public static class PageNavigation
{
	/// <summary>
	/// What the window does with a navigation to <paramref name="uri"/> that <paramref name="cause"/> started while it
	/// shows the Pi at <paramref name="origin"/> (none while signed out: then nothing but <c>about:</c> stays in the
	/// window).
	/// </summary>
	public static Navigation Decide(string uri, NavigationCause cause, Uri? origin)
	{
		if (!Uri.TryCreate(uri, UriKind.Absolute, out var target)) return new Navigation.Cancel();
		if (target.Scheme == "about" || PiOrigin.Contains(uri, origin)) return new Navigation.Allow();
		return cause.Redirected ? new Navigation.Cancel() : Outside(target, cause.UserInitiated);
	}

	/// <summary>
	/// What the window does with a link for a new window to <paramref name="uri"/>; <paramref name="userInitiated"/>: a
	/// person's gesture opened it.
	/// </summary>
	public static Navigation DecideNewWindow(string uri, bool userInitiated) =>
		Uri.TryCreate(uri, UriKind.Absolute, out var target) ? Outside(target, userInitiated) : new Navigation.Cancel();

	/// <summary>
	/// What the window does when WebView2 would launch the app for another scheme's address (a frame's link, a
	/// navigation no other decision saw): nothing. The window opens another app only from its own decisions above.
	/// </summary>
	public static Navigation ExternalScheme() => new Navigation.Cancel();

	static Navigation Outside(Uri target, bool userInitiated) =>
		userInitiated && target.Scheme is "http" or "https" or "mailto"
			? new Navigation.OpenOutside(target)
			: new Navigation.Cancel();
}
