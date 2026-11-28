// When the window shows the page (PageCover.cs): covered until the signed-in page's document committed, said hello in
// the app's version and said it rendered, and again for each new document (a reload, whose hello counts anew); a hello
// in another version covers the page and its controls do not count; a rendered while a navigation away is under way
// shows nothing until that navigation ends without a commit (then the document that stayed is shown), and is dropped
// when it commits; only the latest navigation of the current sign-in counts, so one a newer one replaced can neither end
// the newer one's wait nor be the one whose failure the window acts on, and one of an earlier sign-in can neither commit
// a trusted document nor end the new one's wait; before the app signed in, before a document committed since, and once
// the Pi or the web view's process went away, nothing is trusted.
using Pi.Core;

namespace Pi.Core.Tests;

[TestClass]
public sealed class PageCoverTests
{
	static readonly Uri Pi = new("https://pi-stand-in.example");

	/// <summary>A cover whose owner link's load (navigation 1) committed and whose page said hello.</summary>
	static PageCover Loaded()
	{
		var cover = new PageCover();
		cover.SignedIn(Pi);
		cover.Starting(1);
		cover.Committed(1);
		cover.Hello(HostBridge.Version);
		return cover;
	}

	[TestMethod]
	public void ThePageIsCoveredUntilItsDocumentSaidHelloAndRenderedAndAgainAfterAReload()
	{
		var cover = new PageCover();
		cover.SignedIn(Pi);
		cover.Hello(HostBridge.Version);
		cover.Rendered();
		Assert.IsFalse(cover.PageShown, "nothing is shown before a document committed since the sign-in");
		cover.Starting(1);
		cover.Committed(1);
		cover.Ended(1);
		cover.Rendered();
		Assert.IsFalse(cover.PageShown, "a document that has not said hello stays covered");
		cover.Hello(HostBridge.Version);
		Assert.IsTrue(cover.Greeted);
		Assert.IsFalse(cover.PageShown, "a document that has not rendered stays covered");
		cover.Rendered();
		Assert.IsTrue(cover.PageShown);
		cover.Starting(2);
		cover.Committed(2);
		Assert.IsFalse(cover.PageShown, "a reload's document is covered again");
		Assert.IsFalse(cover.Greeted, "the hello before the commit was the outgoing document's");
		cover.Rendered();
		Assert.IsFalse(cover.PageShown);
		cover.Hello(HostBridge.Version);
		cover.Rendered();
		Assert.IsTrue(cover.PageShown);
	}

	[TestMethod]
	public void AHelloInAnotherVersionCoversThePageAndItsControlsDoNotCount()
	{
		var cover = Loaded();
		cover.Rendered();
		Assert.IsTrue(cover.PageShown);
		// An apply of the bridge plugin brought another version into the page.
		cover.Hello(HostBridge.Version + 1);
		Assert.IsFalse(cover.PageShown);
		Assert.IsFalse(cover.Greeted);
		cover.Rendered();
		Assert.IsFalse(cover.PageShown);
	}

	[TestMethod]
	public void ARenderedWhileANavigationAwayIsUnderWayIsDroppedWhenItCommits()
	{
		var cover = Loaded();
		cover.Starting(2);
		cover.Rendered();
		Assert.IsFalse(cover.PageShown, "the outgoing document's rendered shows nothing");
		cover.Committed(2);
		cover.Ended(2);
		cover.Hello(HostBridge.Version);
		Assert.IsFalse(cover.PageShown, "the new document has not rendered");
		cover.Rendered();
		Assert.IsTrue(cover.PageShown);
	}

	[TestMethod]
	public void ANavigationThatEndsWithoutACommitShowsTheDocumentThatStayedIfItRendered()
	{
		// Rendered before the navigation started.
		var cover = Loaded();
		cover.Rendered();
		cover.Starting(2);
		cover.Ended(2);
		Assert.IsTrue(cover.PageShown);
		// Rendered while it was under way, its only report (Astra, review of chunk 2: it was dropped, the page covered for good).
		cover = Loaded();
		cover.Starting(2);
		cover.Rendered();
		Assert.IsFalse(cover.PageShown);
		cover.Ended(2);
		Assert.IsTrue(cover.PageShown);
	}

	[TestMethod]
	public void ANavigationANewerOneReplacedIsNotTheOneThatCounts()
	{
		var cover = Loaded();
		cover.Starting(2);
		cover.Starting(3);
		Assert.IsFalse(cover.Ended(2), "the window does not act on a replaced navigation's failure");
		cover.Rendered();
		Assert.IsFalse(cover.PageShown, "navigation 3 is still under way");
		cover.Committed(3);
		cover.Hello(HostBridge.Version);
		cover.Rendered();
		Assert.IsTrue(cover.PageShown);
		Assert.IsTrue(cover.Ended(3));
	}

	[TestMethod]
	public void ANavigationOfAnEarlierSignInCountsForNothing()
	{
		// Navigation 7 started, then the page's process ended and the app signed in again on the same origin
		// (Astra, review of chunk 2, round 2: its commit showed the page before the owner link's load began).
		var cover = Loaded();
		cover.Starting(7);
		cover.Lost();
		cover.SignedIn(Pi);
		cover.Committed(7);
		cover.Hello(HostBridge.Version);
		cover.Rendered();
		Assert.IsFalse(cover.PageShown);
		Assert.IsFalse(cover.Ended(7), "its failure is not the new sign-in's");
	}

	[TestMethod]
	public void APageThatWentAwayIsTrustedNoMoreAndNeedsANewDocument()
	{
		var cover = Loaded();
		cover.Rendered();
		cover.Lost();
		Assert.IsFalse(cover.PageShown);
		Assert.IsNull(cover.Origin);
		Assert.IsFalse(cover.Greeted);
		cover.Rendered();
		Assert.IsFalse(cover.PageShown, "the document of a Pi that went away is not shown");
		// Signed in again: the owner link's load fails, and the document that was there before is not trusted either.
		cover.SignedIn(Pi);
		cover.Starting(4);
		cover.Hello(HostBridge.Version);
		cover.Rendered();
		cover.Ended(4);
		Assert.IsFalse(cover.PageShown, "no document committed since the sign-in");
		Assert.IsFalse(new PageCover().PageShown);
	}
}
