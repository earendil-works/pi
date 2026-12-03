// Which of WebView2's navigations counts for the window's state machine (WindowState.cs): the latest started in the
// current sign-in. A commit of it makes the document the window's (`WindowEvent.Committed`); a navigation that ends
// while a newer one had started was replaced (`WindowEvent.NavigationEnded`). It also follows the navigation that
// committed the document there now: when that one fails as if the Pi were gone before the document was shown, the
// document is cut off (it may never say ready), also when a newer navigation had started by then, so the window signs
// in again once no navigation is under way and the document is still covered (`WindowStates.LostThePi`). And whether
// that document can be asked for `ready` again: one a navigation of this sign-in committed, no error page, which a
// replaced navigation left there when the latest ended without a document of its own (`WindowEvent.Adopted`). A new
// sign-in forgets them all, so an earlier sign-in's navigation can neither make a document the window's nor end the new
// one's wait.
namespace Pi.Core;

/// <summary>
/// Which navigation is the one that counts: the latest started in the current sign-in. WebView2 names each navigation
/// by an id; a commit of the latest makes the document the window's, the end of another was replaced. And what is known
/// of the document there now: whether it was cut off (the navigation that committed it failed), and whether it can be
/// asked again.
/// </summary>
public sealed class NavigationIds
{
	ulong? latest;
	ulong? committed;
	/// <summary>The navigations of this sign-in that started and did not end yet.</summary>
	readonly HashSet<ulong> underWay = [];

	/// <summary>
	/// Whether the navigation that committed the document there now failed after it committed, before the document was
	/// shown (WebView2's error page counts too: the failure the window signs in for anyway).
	/// </summary>
	public bool DocumentCutOff { get; private set; }

	/// <summary>Whether the latest navigation failed as if the Pi were gone.</summary>
	public bool LatestUnreachable { get; private set; }

	/// <summary>
	/// Whether the document there now can be asked for <c>ready</c>: a navigation of this sign-in committed it, and it
	/// is no error page (which never answers).
	/// </summary>
	public bool DocumentAskable { get; private set; }

	/// <summary>A sign-in starts: no navigation of the one before counts.</summary>
	public void Forget()
	{
		latest = committed = null;
		underWay.Clear();
		DocumentCutOff = LatestUnreachable = DocumentAskable = false;
	}

	/// <summary>The navigation <paramref name="id"/> started: it is the latest.</summary>
	public void Started(ulong id)
	{
		latest = id;
		underWay.Add(id);
		LatestUnreachable = false;
	}

	/// <summary>Whether <paramref name="id"/> is the latest navigation of this sign-in.</summary>
	public bool IsLatest(ulong id) => id == latest;

	/// <summary>
	/// The navigation <paramref name="id"/> committed the document there now, WebView2's error page if
	/// <paramref name="errorPage"/>.
	/// </summary>
	public void Committed(ulong id, bool errorPage)
	{
		committed = id;
		DocumentCutOff = false;
		DocumentAskable = !errorPage && underWay.Contains(id);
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

	/// <summary>The navigation <paramref name="id"/> ended (after its commit, or without one).</summary>
	public void Ended(ulong id) => underWay.Remove(id);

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
