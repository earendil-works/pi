// Which of WebView2's navigations counts for the window's state machine (WindowState.cs): the latest started in the
// current sign-in. A commit of it is trusted (`WindowEvent.Committed`); a navigation that ends while a newer one had
// started was replaced (`WindowEvent.NavigationEnded`); a new sign-in forgets them all, so an earlier sign-in's
// navigation can neither commit a trusted document nor end the new one's wait.
namespace Pi.Core;

/// <summary>
/// Which navigation is the one that counts: the latest started in the current sign-in. WebView2 names each navigation
/// by an id; a commit of the latest is trusted, the end of another was replaced.
/// </summary>
public sealed class NavigationIds
{
	ulong? latest;

	/// <summary>A sign-in starts: no navigation of the one before counts.</summary>
	public void Forget() => latest = null;

	/// <summary>The navigation <paramref name="id"/> started: it is the latest.</summary>
	public void Started(ulong id) => latest = id;

	/// <summary>Whether <paramref name="id"/> is the latest navigation of this sign-in.</summary>
	public bool IsLatest(ulong id) => id == latest;
}
