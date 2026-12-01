// How the app reaches the Pi it shows: the channel answers the Pi's address and a one-time owner link, which signs the
// web view in as the owner (ERNDL-1085, "Connecting to the running p3"). The app never starts or stops a Pi. Until p3
// runs on Windows (ERNDL-1059) the app's stand-in answers (`Pi/StandInChannel.cs`); p3's command channel, a named pipe,
// takes its place: the window's model (PageModel) knows the channel by this interface only.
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
	/// The key of the Pi's WebView2 profile (PiProfile), known before the Pi answers and the same in every run: its id
	/// once readable (ERNDL-1088), until then its data directory's real path in upper case.
	/// </summary>
	string Key { get; }

	/// <summary>
	/// The Pi's address and a fresh owner link; throws while no Pi answers, its own timeout among it (the app asks
	/// again). Cancelled through <paramref name="cancellation"/> when the window closes.
	/// </summary>
	Task<PiConnection> ConnectAsync(CancellationToken cancellation);
}
