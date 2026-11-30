// When the window shows the page: the cover in the page's background colour stays over the web view until the page said
// `hello` in the bridge's version and that it is `ready` (a frame of it is on screen), and goes up again for each new
// document (a reload), so nothing flashes in another colour and nothing jumps (ERNDL-1084, "No flash"). It also says
// which Pi the window trusts and when its page's controls count: only the Pi's origin, only a document that a
// navigation of the current sign-in committed, only after that document's `hello` in the app's version (a page whose
// bridge speaks another version stays covered, its controls unknown). A Pi that went away, or a web view whose process
// ended, is trusted no more until the app signed in again. As the macOS app's PiWindowModel.
//
// The window feeds it WebView2's navigation events, each with its navigation's id: `NavigationStarting` (Starting),
// `ContentLoading`, which comes when the new document committed (Committed), and `NavigationCompleted` (Ended). A
// `ready` while a navigation away from the document is under way is kept, not shown: if that navigation commits, its
// document starts covered and the report is dropped; if it ends without a commit (cancelled, failed), the document that
// stayed is shown, as it was ready. Only the latest navigation of the current sign-in counts: one that a newer one
// replaced may end after the newer one started, and one of an earlier sign-in may commit or end after the next began.
namespace Pi.Core;

/// <summary>Whether the page is shown, and which Pi's page the window trusts.</summary>
public sealed class PageCover
{
	/// <summary>Whether the page is on screen: it said hello and that it is ready since its document committed.</summary>
	public bool PageShown { get; private set; }

	/// <summary>The Pi whose page the window shows; none before the app signed in, or after its page went away.</summary>
	public Uri? Origin { get; private set; }

	/// <summary>Whether the page's controls count: its document committed in this sign-in and said hello in our version.</summary>
	public bool Greeted { get; private set; }

	/// <summary>The latest navigation that started in this sign-in, if any.</summary>
	ulong? latest;

	/// <summary>Whether <see cref="latest"/> is under way: started, neither committed nor ended.</summary>
	bool navigating;

	/// <summary>Whether a document of the trusted Pi committed since the app signed in, by a navigation it started.</summary>
	bool committed;

	/// <summary>Whether the document there said it is ready while a navigation away from it was under way.</summary>
	bool readyMeanwhile;

	/// <summary>The app signed in to the Pi at <paramref name="origin"/> and loads its owner link.</summary>
	public void SignedIn(Uri origin)
	{
		Lost();
		Origin = origin;
	}

	/// <summary>The Pi went away, or the web view's process ended: cover the page and trust its document no more.</summary>
	public void Lost()
	{
		Origin = null;
		PageShown = false;
		latest = null;
		navigating = false;
		committed = false;
		Greeted = false;
		readyMeanwhile = false;
	}

	/// <summary>The navigation <paramref name="id"/> of the top-level document started.</summary>
	public void Starting(ulong id)
	{
		latest = id;
		navigating = true;
	}

	/// <summary>A new document committed: cover it until it says hello and that it is ready.</summary>
	public void Committed(ulong id)
	{
		bool ours = id == latest;
		if (ours) navigating = false;
		committed = ours && Origin is not null;
		Greeted = false;
		PageShown = false;
		readyMeanwhile = false;
	}

	/// <summary>
	/// The navigation <paramref name="id"/> ended. Without a commit (failed or cancelled) the document that stayed is
	/// shown if it was ready meanwhile. Returns whether it was the latest navigation of this sign-in (whose failure the
	/// window acts on).
	/// </summary>
	public bool Ended(ulong id)
	{
		if (id != latest) return false;
		if (navigating && readyMeanwhile) PageShown = true;
		navigating = false;
		readyMeanwhile = false;
		return true;
	}

	/// <summary>The trusted page's bridge said hello in <paramref name="version"/>: another than ours covers the page.</summary>
	public void Hello(int version)
	{
		if (!committed) return;
		Greeted = version == HostBridge.Version;
		if (Greeted) return;
		PageShown = false;
		readyMeanwhile = false;
	}

	/// <summary>The trusted page said it is ready: shown, or kept while a navigation away from it is under way.</summary>
	public void Ready()
	{
		if (!Greeted) return;
		if (navigating) readyMeanwhile = true;
		else PageShown = true;
	}
}
