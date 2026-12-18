// How the app reaches the Pi it shows (ERNDL-1085, "Connecting"): the channel answers the Pi's origin, and a one-time
// owner link when the window has to sign in anew (WindowState: `Redeeming`, only when the web view keeps no sign-in or
// the Pi refused it). The channel never signs in itself: the window redeems the link in a document of the Pi
// (PageSignIn), as p4's own link page does, so the sign-in is the web view's, named by its user agent. The app never
// starts or stops a Pi. The default Pi on this PC answers over p4's command channel (`LocalPiChannel.cs`) once p4 made
// its data directory, else the app's stand-in (`Pi/StandInChannel.cs`); the channel to a remote Pi comes beside them
// (ERNDL-1088, its Windows part ERNDL-1227): the window's model (PageModel) knows the channel by this interface only.
namespace Pi.Core;

/// <summary>The channel to the Pi the app shows.</summary>
public interface IPiChannel
{
	/// <summary>
	/// The key of the Pi's WebView2 profile (PiProfile), known before the Pi answers and the same in every run: a remote
	/// Pi's id (ERNDL-1088); a Pi on this PC's data directory's real path in upper case until its id is readable (the
	/// stand-in's folder for now).
	/// </summary>
	string Key { get; }

	/// <summary>
	/// The Pi's origin (scheme, host and port); throws while no Pi answers, its own timeout among it (the app asks
	/// again). Cancelled through <paramref name="cancellation"/> when the window closes.
	/// </summary>
	Task<Uri> ConnectAsync(CancellationToken cancellation);

	/// <summary>
	/// A fresh one-time owner link of the Pi (p4's form: <c>/_p4/sign-in/owner/#&lt;token&gt;</c> on its origin, under
	/// <c>/_pi-roam/</c> from step 2 of the rename on), which signs a browser in: never logged. Throws when the Pi gives
	/// none. Cancelled through <paramref name="cancellation"/> when the window closes.
	/// </summary>
	Task<Uri> OwnerLinkAsync(CancellationToken cancellation);
}
