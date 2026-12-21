// What the window's state machine (WindowState.cs) and its recoveries need to know of WebView2's navigations since the
// window's latest load (the sign-in's document, the route, a reload): the events PageModel derives from them for the
// table. Which may still commit (`Pending`: started, neither committed nor ended): the window waits until none may
// (`Settled`), before it checks the sign-in, before it shows a document said ready meanwhile and before it finds the Pi
// lost, since a replaced navigation may still bring a document of the Pi after the latest ended (WebView2 ends every
// navigation it started, also a replaced one; one that committed brings no other document). Whether the latest failed
// as if the Pi were gone (or the load was refused). And the navigation that committed the document there now: when that
// one fails as if the Pi were gone before the document was shown, the document is cut off (`Failed`: the state
// machine's `CutOff`; it may never say ready), also when a newer navigation had started by then, so the window has lost
// the Pi once none may still commit and the document is still covered (`WindowMachine.LostThePi`). Each load forgets
// them all, so a navigation from before it can neither end its wait nor cut off a document it did not commit since.
namespace Pi.Core;

/// <summary>
/// The navigations since the window's latest load, by WebView2's ids: which may still commit (<see cref="Pending"/>,
/// <see cref="Settled"/>), whether the latest failed as if the Pi were gone, and which one committed the document there
/// now.
/// </summary>
public sealed class NavigationIds
{
	/// <summary>The latest navigation since the load (none: the load's own has not started yet).</summary>
	ulong? latest;

	/// <summary>The navigation that committed the document there now, until the document was shown.</summary>
	ulong? committed;

	/// <summary>The navigations since the load that started and have neither committed nor ended yet.</summary>
	readonly HashSet<ulong> uncommitted = [];

	/// <summary>Whether a navigation since the load may still commit a document.</summary>
	public bool Pending => uncommitted.Count > 0;

	/// <summary>
	/// Whether the navigations since the load settled: one started (the load's own, until then, is still to come) and
	/// none may still commit. The window's wait for a navigation ends then (WindowState).
	/// </summary>
	public bool Settled => latest is not null && !Pending;

	/// <summary>Whether the latest navigation failed as if the Pi were gone.</summary>
	public bool LatestUnreachable { get; private set; }

	/// <summary>A load starts: no navigation from before it counts.</summary>
	public void Forget()
	{
		latest = committed = null;
		LatestUnreachable = false;
		uncommitted.Clear();
	}

	/// <summary>The navigation <paramref name="id"/> started: it is the latest.</summary>
	public void Started(ulong id)
	{
		latest = id;
		LatestUnreachable = false;
		uncommitted.Add(id);
	}

	/// <summary>
	/// WebView2 refused the load at once: no navigation started for it, and it failed as if the Pi were gone.
	/// </summary>
	public void Refused() => LatestUnreachable = true;

	/// <summary>The navigation <paramref name="id"/> ended (one from before the load changes nothing here).</summary>
	public void Ended(ulong id) => uncommitted.Remove(id);

	/// <summary>The navigation <paramref name="id"/> committed the document there now.</summary>
	public void Committed(ulong id)
	{
		committed = id;
		uncommitted.Remove(id);
	}

	/// <summary>
	/// The navigation <paramref name="id"/> failed as if the Pi were gone: whether that cuts off the document there now
	/// (<paramref name="id"/> committed it, and it was not shown since; WebView2's error page counts too: the Pi is
	/// lost with it anyway).
	/// </summary>
	public bool Failed(ulong id)
	{
		LatestUnreachable |= id == latest;
		return id == committed;
	}

	/// <summary>
	/// The document there now is shown: it said ready, so a failure of its navigation, before or later, cuts nothing
	/// off.
	/// </summary>
	public void DocumentShown() => committed = null;
}
