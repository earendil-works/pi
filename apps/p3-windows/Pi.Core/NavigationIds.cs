// Which of WebView2's navigations counts for the window's state machine (WindowState.cs): the latest started in the
// current sign-in. A commit of it makes the document the window's (`WindowEvent.Committed`); a navigation that ends
// while a newer one had started was replaced (`WindowEvent.NavigationEnded`). It also follows the navigation that
// committed the document there now: when that one fails as if the Pi were gone before the document was shown, the
// document is cut off (it may never say ready), also when a newer navigation had started by then, so the window signs
// in again once no navigation is under way and the document is still covered (`WindowStates.LostThePi`). And whether
// that document can be asked for `ready` again: one of the Pi committed since the sign-in (on its origin, no error
// page), which a navigation other than the latest left there (a replaced one, or one an earlier sign-in started) when
// the latest ended without a document of its own (`WindowEvent.Adopted`). A new sign-in forgets them all, so an earlier
// sign-in's navigation can neither end the new one's wait nor cut off a document it did not commit since.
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

	/// <summary>
	/// Whether the navigation that committed the document there now failed after it committed, before the document was
	/// shown (WebView2's error page counts too: the failure the window signs in for anyway).
	/// </summary>
	public bool DocumentCutOff { get; private set; }

	/// <summary>Whether the latest navigation failed as if the Pi were gone.</summary>
	public bool LatestUnreachable { get; private set; }

	/// <summary>
	/// Whether the document there now is one of the Pi that can be asked for <c>ready</c>: it committed since the
	/// sign-in, on the Pi's origin, and it is no error page (which never answers, nor does an <c>about:</c> page). Only
	/// its <c>ready</c> counts, and the window adopts it rather than signing in again when the latest navigation failed.
	/// </summary>
	public bool DocumentAskable { get; private set; }

	/// <summary>A sign-in starts: no navigation of the one before counts.</summary>
	public void Forget()
	{
		latest = committed = null;
		DocumentCutOff = LatestUnreachable = DocumentAskable = false;
	}

	/// <summary>The navigation <paramref name="id"/> started: it is the latest.</summary>
	public void Started(ulong id)
	{
		latest = id;
		LatestUnreachable = false;
	}

	/// <summary>Whether <paramref name="id"/> is the latest navigation of this sign-in.</summary>
	public bool IsLatest(ulong id) => id == latest;

	/// <summary>
	/// The navigation <paramref name="id"/> committed the document there now, a document of the Pi if
	/// <paramref name="piDocument"/> (else WebView2's error page, or an <c>about:</c> page).
	/// </summary>
	public void Committed(ulong id, bool piDocument)
	{
		committed = id;
		DocumentCutOff = false;
		DocumentAskable = piDocument;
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
