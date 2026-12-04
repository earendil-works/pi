// What the window's state machine (WindowState.cs) and its recoveries need to know of WebView2's navigations in the
// current sign-in. Which may still commit (`Pending`: started, neither committed nor ended): the window waits until
// none may (`Settled`), before it shows a document said ready meanwhile and before it signs in again, since a replaced
// navigation may still bring a document of the Pi after the latest ended (WebView2 ends every navigation it started,
// also a replaced one; one that committed brings no other document). Whether the latest failed as if the Pi were gone.
// And the navigation that committed the document there now: when that one fails as if the Pi were gone before the
// document was shown, the document is cut off (it may never say ready), also when a newer navigation had started by
// then, so the window signs in again once none may still commit and the document is still covered
// (`WindowStates.LostThePi`). A new sign-in forgets them all, so an earlier sign-in's navigation can neither end the
// new one's wait nor cut off a document it did not commit since.
namespace Pi.Core;

/// <summary>
/// The current sign-in's navigations, by WebView2's ids: which may still commit (<see cref="Pending"/>,
/// <see cref="Settled"/>), whether the latest failed as if the Pi were gone, and whether the document there now was cut
/// off (the navigation that committed it failed).
/// </summary>
public sealed class NavigationIds
{
	ulong? latest;
	ulong? committed;

	/// <summary>This sign-in's navigations that started and have neither committed nor ended yet.</summary>
	readonly HashSet<ulong> uncommitted = [];

	/// <summary>Whether a navigation of this sign-in may still commit a document.</summary>
	public bool Pending => uncommitted.Count > 0;

	/// <summary>
	/// Whether this sign-in's navigations settled: one started (the owner link's, until then, is still to come) and none
	/// may still commit. The window's wait for a navigation ends then (WindowState).
	/// </summary>
	public bool Settled => latest is not null && !Pending;

	/// <summary>
	/// Whether the navigation that committed the document there now failed after it committed, before the document was
	/// shown (WebView2's error page counts too: the failure the window signs in for anyway).
	/// </summary>
	public bool DocumentCutOff { get; private set; }

	/// <summary>Whether the latest navigation failed as if the Pi were gone.</summary>
	public bool LatestUnreachable { get; private set; }

	/// <summary>A sign-in starts: no navigation of the one before counts.</summary>
	public void Forget()
	{
		latest = committed = null;
		DocumentCutOff = LatestUnreachable = false;
		uncommitted.Clear();
	}

	/// <summary>The navigation <paramref name="id"/> started: it is the latest.</summary>
	public void Started(ulong id)
	{
		latest = id;
		LatestUnreachable = false;
		uncommitted.Add(id);
	}

	/// <summary>The navigation <paramref name="id"/> ended (an earlier sign-in's changes nothing here).</summary>
	public void Ended(ulong id) => uncommitted.Remove(id);

	/// <summary>The navigation <paramref name="id"/> committed the document there now.</summary>
	public void Committed(ulong id)
	{
		committed = id;
		DocumentCutOff = false;
		uncommitted.Remove(id);
	}

	/// <summary>
	/// The navigation <paramref name="id"/> failed as if the Pi were gone: the document there now is cut off if
	/// <paramref name="id"/> committed it.
	/// </summary>
	public void Failed(ulong id)
	{
		DocumentCutOff |= id == committed;
		LatestUnreachable |= id == latest;
	}

	/// <summary>
	/// The document there now is shown: it said ready, so a failure of its navigation, before or later, cuts nothing
	/// off.
	/// </summary>
	public void DocumentShown()
	{
		committed = null;
		DocumentCutOff = false;
	}
}
