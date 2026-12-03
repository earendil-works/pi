// How the app reaches the Pi it shows: the channel answers the Pi's address and a one-time owner link, which signs the
// web view in as the owner (ERNDL-1085, "Connecting"). The app never starts or stops a Pi. For now the app's stand-in
// answers (`Pi/StandInChannel.cs`); the channel to a remote Pi takes its place (ERNDL-1088, its Windows part
// ERNDL-1227), and a Pi on this PC waits for p3's command channel on Windows (ERNDL-1059): the window's model
// (PageModel) knows the channel by this interface only.
namespace Pi.Core;

/// <summary>
/// Where the app finds the Pi it shows: the address of its page and an owner link that signs a browser in.
/// </summary>
/// <param name="Origin">The Pi's page: scheme, host and port.</param>
/// <param name="OwnerLink">A one-time owner link on <paramref name="Origin"/>.</param>
public sealed record PiConnection(Uri Origin, Uri OwnerLink)
{
	/// <summary>Without the owner link, which signs a browser in: kept out of logs.</summary>
	public override string ToString() => $"PiConnection {{ Origin = {Origin} }}";
}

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
	/// The Pi's address and a fresh owner link; throws while no Pi answers, its own timeout among it (the app asks
	/// again). Cancelled through <paramref name="cancellation"/> when the window closes.
	/// </summary>
	Task<PiConnection> ConnectAsync(CancellationToken cancellation);
}
