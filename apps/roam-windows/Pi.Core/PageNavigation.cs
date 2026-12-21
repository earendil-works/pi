// Where the page may go, as the window's state says (WindowState): while the window opens the sign-in's document
// (PageSignIn) only that load; in the sign-in's other steps nothing, and nothing opens outside (the page is covered, so
// no navigation then is a person's); else never that document, and the Pi's own pages stay in the window; a link to
// another site a person follows opens in the person's browser, as a browser would open it in another tab; anything else
// goes nowhere. Only a person opens another app: a page's script that goes to another site, a redirect to one and a new
// window the page opens without a person's gesture open nothing. A link for a new window never stays: the skeleton has
// one window, so a web address a person follows opens in the browser (the Pi's own too) and anything else,
// `about:blank` among it, goes nowhere. A frame's own navigations inside the page are the page's business (its own
// content security policy decides) and never reach this decision: WebView2 asks the app about the top-level document's
// only (`NavigationStarting`). A new window a frame opens does reach it (`NewWindowRequested`), decided as the page's.
// An address of another app's scheme a frame goes to is never launched (`Pi/PageHost.cs`,
// `LaunchingExternalUriScheme`).
namespace Pi.Core;

/// <summary>What the window does with a navigation of its top-level document.</summary>
public abstract record Navigation
{
	/// <summary>
	/// The Pi's own page, <c>about:</c>, or the sign-in's document while it opens: the window loads it.
	/// </summary>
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
	/// What the window does in <paramref name="state"/> with a navigation to <paramref name="uri"/> that
	/// <paramref name="cause"/> started, as the state says (WindowState): while it opens the sign-in's document, nothing
	/// but that document's load (the document before the sign-in cannot navigate meanwhile); while any other step of a
	/// sign-in is under way, or under a fallback that names no Pi, nothing; in any other state never that
	/// document (Back from the Pi's root would land on a document that never says ready); else the Pi's own pages and
	/// <c>about:</c> stay, and another site a person follows opens outside.
	/// </summary>
	public static Navigation Decide(WindowState state, string uri, NavigationCause cause)
	{
		if (!Uri.TryCreate(uri, UriKind.Absolute, out var target)) return new Navigation.Cancel();
		return state switch
		{
			WindowState.Opening opening =>
				PageSignIn.Is(uri, opening.Origin) ? new Navigation.Allow() : new Navigation.Cancel(),
			// Signing in, the page covered: no navigation then is a person's, and none opens outside (measured: one
			// WebView2 marked as the user's, at an error page of the sign-in's document, opened it in the person's
			// browser); nor does one replace the sign-in's document under its scripts.
			// Nor under a fallback that names no Pi (the browser gone while connecting or waiting for one).
			{ SigningIn: true } or WindowState.Fallback { Origin: null } => new Navigation.Cancel(),
			{ Pi: { } origin } when PageSignIn.Is(uri, origin) => new Navigation.Cancel(),
			{ Pi: { } origin } when target.Scheme == "about" || PiOrigin.Contains(uri, origin) => new Navigation.Allow(),
			_ => cause.Redirected ? new Navigation.Cancel() : Outside(target, cause.UserInitiated),
		};
	}

	/// <summary>
	/// What the window does in <paramref name="state"/> with a link for a new window to <paramref name="uri"/>;
	/// <paramref name="userInitiated"/>: a person's gesture opened it. Nothing while signing in or under a fallback that
	/// names no Pi (no person's, as for a navigation then).
	/// </summary>
	public static Navigation DecideNewWindow(WindowState state, string uri, bool userInitiated) =>
		!state.SigningIn && state is not WindowState.Fallback { Origin: null } &&
		Uri.TryCreate(uri, UriKind.Absolute, out var target)
			? Outside(target, userInitiated)
			: new Navigation.Cancel();

	static Navigation Outside(Uri target, bool userInitiated) =>
		userInitiated && target.Scheme is "http" or "https" or "mailto"
			? new Navigation.OpenOutside(target)
			: new Navigation.Cancel();
}
