// The window's states and their transitions (WindowState.cs), row by row as ERNDL-1474's table ("The window's states
// (macOS and Windows apps)") writes them. Signing in: a sign-in starts from measuring, loading, shown and signed out,
// the channel asked at once or after the wait, and changes nothing while one is under way; the channel's answer opens
// the sign-in's document, no Pi waits; the document's commit and the end of its navigation once none may still commit
// check the sign-in kept, or wait for a Pi without a document of the Pi; a valid sign-in, or one redeemed, loads the
// root once measured, else measures first; none kept, or refused, redeems an owner link, a refused link once more, then
// waits; any failure waits; a refused load of the sign-in's document waits. Measuring: measured loads the root, and
// says the hello a document of the Pi committing or saying hello meanwhile is owed, which a bye or a hello in another
// version drops; a commit while signing in counts for nothing. Signed out: nothing but a sign-in moves it; a page says
// it from a document of the Pi there, loading or shown, else it counts for nothing. The page: a commit covers the new
// document and has the app say hello, and ends the wait once no navigation may still commit (a commit while one may
// leaves it under way, and a ready kept is dropped); whether a document of the Pi is there (committed since the load on
// its origin, by whichever navigation; no error page, no `about:` page); the hello's number is what a ready must reach,
// and the pointer is given again; a ready with that number or a later one shows the document of the Pi there, an older
// one, one with nothing asked or one with no document of the Pi there shows nothing; a ready during a navigation away
// is kept and shows the document once no navigation may still commit, also when another replaced the first; a page
// hello covers and has the app say hello again, a hello in another version and a bye cover and ask nothing (both drop
// what was asked and a ready kept); a refused load of the root leaves no navigation under way; the document cut off;
// the window lost its Pi, and signs in again, once no navigation may still commit, when the latest navigation failed as
// if the Pi were gone and left no document of the Pi, or when the document there was cut off before it was shown; a
// download does not itself sign in; each state's debug string and progress indicator, in the macOS app's words; and
// what is known of the navigations (NavigationIds.cs): which of those since the load may still commit and when they
// settled, none from before it, whether the latest failed, and whether a failure cut off the document there before it
// was shown. The shared traces: ConformanceTests; the events in the order WebView2 raises them, through the production
// glue: PageModelTests.
using Pi.Core;

namespace Pi.Core.Tests;

[TestClass]
public sealed class WindowStateTests
{
	static readonly Uri Pi = new("https://pi-stand-in.example");
	static readonly WindowEffect[] Hello = [new WindowEffect.Hello()];
	static readonly WindowEffect[] Again = [new WindowEffect.GiveAgain()];
	static readonly WindowEffect[] Nothing = [];
	static readonly WindowEffect[] Wait = [new WindowEffect.Wait()];
	static readonly WindowEffect[] Redeem = [new WindowEffect.Redeem(Pi)];

	/// <summary>A loading state: a document of the Pi there unless not <paramref name="document"/>.</summary>
	static WindowState Loading(
		long? asked, bool navigating = false, bool readyMeanwhile = false, bool document = true, bool cutOff = false) =>
		new WindowState.Loading(Pi, document, cutOff, asked,
			navigating ? new NavigationState.UnderWay(readyMeanwhile) : new NavigationState.None());

	/// <summary>A shown state, having answered the hello numbered <paramref name="asked"/>.</summary>
	static WindowState Shown(long asked = 5, bool navigating = false) => new WindowState.Shown(Pi, asked, navigating);

	/// <summary>The root's load: nothing committed yet, its navigation under way.</summary>
	static readonly WindowState Loads = Loading(null, navigating: true, document: false);

	static readonly WindowState Connecting = new WindowState.Connecting();
	static readonly WindowState WaitingForPi = new WindowState.WaitingForPi();
	static readonly WindowState Measuring = new WindowState.Measuring(Pi, false);
	static readonly WindowState Owed = new WindowState.Measuring(Pi, true);
	static readonly WindowState SignedOut = new WindowState.SignedOut(Pi);

	/// <summary>The states of a sign-in under way.</summary>
	static readonly WindowState[] SigningIn =
	[
		Connecting, WaitingForPi, new WindowState.Opening(Pi, false), new WindowState.Opening(Pi, true),
		new WindowState.Checking(Pi), new WindowState.Redeeming(Pi, false), new WindowState.Redeeming(Pi, true),
	];

	/// <summary>The states before a document of the page: signing in, signed out, measuring.</summary>
	static readonly WindowState[] BeforeADocument = [.. SigningIn, SignedOut, Measuring, Owed];

	/// <summary>
	/// Every state the transitions reach, with its debug string and whether the cover shows a progress indicator in it.
	/// </summary>
	static readonly (WindowState State, string Line, bool Loads)[] Table =
	[
		(Connecting, "connecting", true),
		(WaitingForPi, "waiting for Pi", false),
		(new WindowState.Opening(Pi, false), "opening the sign-in", true),
		(new WindowState.Opening(Pi, true), "opening the sign-in", true),
		(new WindowState.Checking(Pi), "checking the sign-in", true),
		(new WindowState.Redeeming(Pi, false), "redeeming an owner link", true),
		(new WindowState.Redeeming(Pi, true), "redeeming an owner link", true),
		(SignedOut, "signed out", false),
		(Measuring, "measuring the window", true),
		(Owed, "measuring the window", true),
		(Loading(null, document: false), "loading: no document", true),
		(Loads, "loading: no document, navigating", true),
		(Loading(3, document: false), "loading: no document, asked 3", true),
		(Loading(null), "loading: document", true),
		(Loading(5), "loading: document, asked 5", true),
		(Loading(5, navigating: true), "loading: document, asked 5, navigating", true),
		(
			Loading(5, navigating: true, readyMeanwhile: true),
			"loading: document, asked 5, navigating, ready meanwhile", true),
		(Loading(3, cutOff: true), "loading: document, cut off, asked 3", true),
		(
			Loading(3, navigating: true, readyMeanwhile: true, cutOff: true),
			"loading: document, cut off, asked 3, navigating, ready meanwhile", true),
		(Shown(), "shown", false),
		(Shown(navigating: true), "shown, navigating", false),
	];

	/// <summary>Asserts the state after <paramref name="event"/> in <paramref name="state"/> and its effects.</summary>
	static void AssertNext(
		WindowState state, WindowEvent @event, WindowState expected, WindowEffect[] effects, string? why = null)
	{
		var (next, done) = WindowStates.Next(state, @event);
		Assert.AreEqual(expected, next, why ?? $"{state} after {@event}");
		CollectionAssert.AreEqual(effects, done.ToArray(), why ?? $"{state} after {@event}");
	}

	static WindowEvent Ready(long sequence) => new WindowEvent.Ready(sequence);

	/// <summary>
	/// Navigation ids where navigation 1 committed the document there and 2 is the latest; navigation 2 failed as if the
	/// Pi were gone if <paramref name="latestUnreachable"/>.
	/// </summary>
	static NavigationIds Ids(bool latestUnreachable)
	{
		var ids = new NavigationIds();
		ids.Started(1);
		ids.Committed(1);
		ids.Started(2);
		if (latestUnreachable) ids.Failed(2);
		// Both ended, as WebView2 ends every navigation it started.
		ids.Ended(1);
		ids.Ended(2);
		return ids;
	}

	static readonly WindowEvent Started = new WindowEvent.NavigationStarted();
	/// <summary>A navigation ended, and none may still commit.</summary>
	static readonly WindowEvent Ended = new WindowEvent.NavigationEnded(Settled: true);

	/// <summary>
	/// A navigation ended while another may still commit (a replaced one's end, or the latest's before it).
	/// </summary>
	static readonly WindowEvent EndedUnsettled = new WindowEvent.NavigationEnded(Settled: false);

	/// <summary>A document of the Pi, and no navigation may still commit (the latest's, as a rule).</summary>
	static readonly WindowEvent DocumentSettled = new WindowEvent.Committed(Document: true, Settled: true);

	/// <summary>A document of the Pi while another navigation may still commit (a replaced one's, as a rule).</summary>
	static readonly WindowEvent DocumentUnsettled = new WindowEvent.Committed(Document: true, Settled: false);

	/// <summary>
	/// WebView2's error page or an <c>about:</c> page while another navigation may still commit.
	/// </summary>
	static readonly WindowEvent ErrorPage = new WindowEvent.Committed(Document: false, Settled: false);

	static WindowEvent Checked(SignInCheck result, bool measured = true) => new WindowEvent.Checked(result, measured);

	static WindowEvent Redeemed(Redemption result, bool measured = true) => new WindowEvent.Redeemed(result, measured);

	[TestMethod]
	public void ASignInStartsFromAPageOrSignedOutAndChangesNothingWhileOneIsUnderWay()
	{
		WindowState[] from = [SignedOut, Measuring, Owed, .. Table.Select(row => row.State).Where(state =>
			state is WindowState.Loading or WindowState.Shown)];
		foreach (var state in from)
		{
			AssertNext(state, new WindowEvent.SignInStarted(AfterAWait: false), Connecting,
				[new WindowEffect.GiveAgain(), new WindowEffect.Ask()]);
			AssertNext(state, new WindowEvent.SignInStarted(AfterAWait: true), WaitingForPi,
				[new WindowEffect.GiveAgain(), new WindowEffect.Wait()]);
		}
		// One sign-in at a time.
		foreach (var state in SigningIn)
		{
			foreach (bool afterAWait in new[] { false, true })
				AssertNext(state, new WindowEvent.SignInStarted(afterAWait), state, Nothing);
		}
	}

	[TestMethod]
	public void TheChannelsAnswerOpensTheSignInsDocumentAndNoPiIsWaitedFor()
	{
		AssertNext(Connecting, new WindowEvent.Connected(Pi), new WindowState.Opening(Pi, false),
			[new WindowEffect.Open(Pi)]);
		AssertNext(Connecting, new WindowEvent.NoPi(), WaitingForPi, Wait);
		AssertNext(WaitingForPi, new WindowEvent.Waited(), Connecting, [new WindowEffect.Ask()]);
		// Nothing else moves them: a wait's end while connecting, an answer while waiting.
		AssertNext(Connecting, new WindowEvent.Waited(), Connecting, Nothing);
		AssertNext(WaitingForPi, new WindowEvent.Connected(Pi), WaitingForPi, Nothing);
		AssertNext(WaitingForPi, new WindowEvent.NoPi(), WaitingForPi, Nothing);
	}

	[TestMethod]
	public void TheSignInsDocumentIsCheckedOnceNoNavigationMayStillCommitAndWithoutOneThePiIsWaitedFor()
	{
		var opening = new WindowState.Opening(Pi, false);
		var opened = new WindowState.Opening(Pi, true);
		AssertNext(opening, DocumentUnsettled, opened, Nothing);
		AssertNext(opened, ErrorPage, opening, Nothing, "the latest commit decides");
		AssertNext(opened, EndedUnsettled, opened, Nothing, "another navigation may still commit");
		AssertNext(opened, Ended, new WindowState.Checking(Pi), [new WindowEffect.Check(Pi)]);
		AssertNext(opening, Ended, WaitingForPi, Wait, "an error page, or nothing committed");
		AssertNext(opening, new WindowEvent.LoadRefused(), WaitingForPi, Wait);
		// The page's own events and a measurement change nothing while it opens.
		WindowEvent[] others =
		[
			Started, new WindowEvent.Hello(), new WindowEvent.Bye(), new WindowEvent.ForeignHello(), Ready(9),
			new WindowEvent.Said(3), new WindowEvent.Measured(), new WindowEvent.CutOff(), new WindowEvent.SignedOut(),
		];
		foreach (var @event in others) AssertNext(opened, @event, opened, Nothing);
	}

	[TestMethod]
	public void AValidSignInLoadsTheRootOnceMeasuredAndNoneOrARefusedOneRedeemsAnOwnerLink()
	{
		var checking = new WindowState.Checking(Pi);
		AssertNext(checking, Checked(SignInCheck.Valid), Loads, [new WindowEffect.Load(Pi)]);
		AssertNext(checking, Checked(SignInCheck.Valid, measured: false), Measuring, Nothing);
		AssertNext(checking, Checked(SignInCheck.None), new WindowState.Redeeming(Pi, false), Redeem);
		AssertNext(checking, Checked(SignInCheck.Refused), new WindowState.Redeeming(Pi, false), Redeem);
		AssertNext(checking, Checked(SignInCheck.Failed), WaitingForPi, Wait);
		AssertNext(checking, DocumentSettled, checking, Nothing, "a commit while signing in counts for nothing");
		AssertNext(checking, Redeemed(Redemption.Kept), checking, Nothing);
	}

	[TestMethod]
	public void ARedeemedLinkSignsInARefusedOneIsTriedOnceMoreAndAFailureWaitsForThePi()
	{
		var first = new WindowState.Redeeming(Pi, false);
		var second = new WindowState.Redeeming(Pi, true);
		foreach (var redeeming in new[] { first, second })
		{
			AssertNext(redeeming, Redeemed(Redemption.Kept), Loads, [new WindowEffect.Load(Pi)]);
			AssertNext(redeeming, Redeemed(Redemption.Kept, measured: false), Measuring, Nothing);
			AssertNext(redeeming, Redeemed(Redemption.Failed), WaitingForPi, Wait);
			AssertNext(redeeming, Checked(SignInCheck.Valid), redeeming, Nothing);
		}
		AssertNext(first, Redeemed(Redemption.Refused), second, Redeem);
		AssertNext(second, Redeemed(Redemption.Refused), WaitingForPi, Wait);
	}

	[TestMethod]
	public void MeasuredLoadsTheRootAndSaysTheHelloADocumentOfThePiIsOwed()
	{
		AssertNext(Measuring, new WindowEvent.Measured(), Loads, [new WindowEffect.Load(Pi)]);
		AssertNext(Owed, new WindowEvent.Measured(), Loads, [new WindowEffect.Load(Pi), new WindowEffect.Hello()]);
		AssertNext(Measuring, DocumentSettled, Owed, Nothing);
		AssertNext(Measuring, DocumentUnsettled, Owed, Nothing);
		AssertNext(Measuring, new WindowEvent.Hello(), Owed, Nothing);
		AssertNext(Measuring, ErrorPage, Measuring, Nothing, "no document of the Pi: owed nothing");
		AssertNext(Owed, new WindowEvent.Bye(), Measuring, Nothing);
		AssertNext(Owed, new WindowEvent.ForeignHello(), Measuring, Nothing);
		AssertNext(Owed, Ready(9), Owed, Nothing);
		AssertNext(Owed, new WindowEvent.SignedOut(), Owed, Nothing);
		// A measurement anywhere else loads nothing.
		foreach (var (state, _, _) in Table.Where(row => row.State is not WindowState.Measuring))
			AssertNext(state, new WindowEvent.Measured(), state, Nothing);
	}

	[TestMethod]
	public void SignedOutChangesOnlyWithASignIn()
	{
		WindowEvent[] events =
		[
			new WindowEvent.Connected(Pi), new WindowEvent.NoPi(), new WindowEvent.Waited(), Checked(SignInCheck.Valid),
			Redeemed(Redemption.Kept), new WindowEvent.Measured(), new WindowEvent.LoadRefused(), Started,
			DocumentSettled, Ended, new WindowEvent.CutOff(), new WindowEvent.Hello(), new WindowEvent.ForeignHello(),
			new WindowEvent.Bye(), Ready(9), new WindowEvent.Said(3), new WindowEvent.SignedOut(),
		];
		foreach (var @event in events) AssertNext(SignedOut, @event, SignedOut, Nothing);
	}

	[TestMethod]
	public void APageThatSaysSignedOutFromADocumentOfThePiThereIsSignedOut()
	{
		var signedOut = new WindowEvent.SignedOut();
		WindowState[] there =
		[
			Loading(4), Loading(null), Loading(3, navigating: true, readyMeanwhile: true), Loading(2, cutOff: true),
			Shown(), Shown(navigating: true),
		];
		foreach (var state in there) AssertNext(state, signedOut, SignedOut, Nothing);
		// No document of the Pi there (nothing committed since the load, an error page): one the window no longer loads.
		foreach (var state in new[] { Loads, Loading(4, document: false) }) AssertNext(state, signedOut, state, Nothing);
		// While signing in, measuring or signed out already: nothing.
		foreach (var state in BeforeADocument) AssertNext(state, signedOut, state, Nothing);
	}

	[TestMethod]
	public void ARefusedLoadOfTheRootLeavesNoNavigationUnderWay()
	{
		// Astra, review of the migration, round 8: the root's navigation, never started, was waited for.
		var refused = new WindowEvent.LoadRefused();
		AssertNext(Loads, refused, Loading(null, document: false), Nothing);
		AssertNext(Shown(), refused, Shown(), Nothing);
		foreach (var state in new[] { WaitingForPi, Connecting, Measuring, SignedOut })
			AssertNext(state, refused, state, Nothing);
	}

	[TestMethod]
	public void ACommitWithNoNavigationThatMayStillCommitCoversTheNewDocumentAsksItAndEndsTheWait()
	{
		WindowState[] states =
		[
			Loads, Loading(3, navigating: true, readyMeanwhile: true), Shown(), Shown(navigating: true), Loading(2),
			Loading(2, cutOff: true),
		];
		foreach (var state in states) AssertNext(state, DocumentSettled, Loading(null), Hello);
		// The document of a sign-in given up, or an `about:` page before the sign-in: nothing is asked.
		foreach (var state in BeforeADocument.Where(state => state is not WindowState.Measuring and not
			WindowState.Opening))
			AssertNext(state, DocumentSettled, state, Nothing);
	}

	[TestMethod]
	public void ACommitWhileAnotherNavigationMayStillCommitLeavesItUnderWayAndAnEndBeforeItsChangesNothing()
	{
		// Another navigation may still commit (the latest, or a replaced one): its commit or end decides; a ready kept is
		// dropped. Asked all the same: a document of the Pi that stays answers it.
		foreach (var (commit, document) in new[] { (DocumentUnsettled, true), (ErrorPage, false) })
		{
			AssertNext(Loading(3, navigating: true, readyMeanwhile: true), commit,
				Loading(null, navigating: true, document: document), Hello);
			AssertNext(Shown(navigating: true), commit, Loading(null, navigating: true, document: document), Hello);
			AssertNext(Shown(), commit, Loading(null, document: document), Hello);
			AssertNext(Loading(4), commit, Loading(null, document: document), Hello);
			AssertNext(Loads, commit, Loading(null, navigating: true, document: document), Hello);
		}
		// An `about:` page with no navigation that may still commit: no document of the Pi, and the wait is over.
		AssertNext(Loading(null, navigating: true), new WindowEvent.Committed(Document: false, Settled: true),
			Loading(null, document: false), Hello);
		foreach (var (state, _, _) in Table) AssertNext(state, EndedUnsettled, state, Nothing);
	}

	[TestMethod]
	public void ADocumentOfThePiIsOneCommittedSinceTheLoadWhicheverNavigationCommittedIt()
	{
		// The root loads: nothing of the Pi there yet.
		var state = WindowStates.Next(Measuring, new WindowEvent.Measured()).State;
		Assert.IsFalse(((WindowState.Loading)state).Document);
		// Astra, review of the migration, round 2: one an earlier navigation commits since is the Pi's too.
		state = WindowStates.Next(state, DocumentUnsettled).State;
		Assert.IsTrue(((WindowState.Loading)state).Document);
		state = WindowStates.Next(state, ErrorPage).State;
		Assert.IsFalse(((WindowState.Loading)state).Document, "an error page or an about: page never answers");
		// The page there covered by its own hello or bye is still the Pi's.
		AssertNext(Shown(), new WindowEvent.Bye(), Loading(null), Again);
		AssertNext(Loading(null, document: false), new WindowEvent.Bye(), Loading(null, document: false), Again);
	}

	[TestMethod]
	public void TheHelloSentIsWhatAReadyMustReachAndThePointerIsGivenAgain()
	{
		var said = new WindowEvent.Said(7);
		AssertNext(Loading(null), said, Loading(7), Again);
		AssertNext(Loading(3, navigating: true), said, Loading(7, navigating: true), Again);
		AssertNext(Loading(null, document: false), said, Loading(7, document: false), Again, "an error page: asked");
		AssertNext(Shown(), said, Shown(), Again, "asked again after a failed script: still shown");
		foreach (var state in BeforeADocument) AssertNext(state, said, state, Nothing);
	}

	[TestMethod]
	public void AReadyWithTheLatestHellosNumberOrALaterOneShowsTheDocumentOfThePiThere()
	{
		AssertNext(Loading(4), Ready(4), Shown(4), Nothing);
		AssertNext(Loading(4), Ready(9), Shown(4), Nothing, "later values of the same document");
		AssertNext(Loading(4, cutOff: true), Ready(4), Shown(4), Nothing, "cut off, it said ready all the same");
		AssertNext(Loading(4), Ready(3), Loading(4), Nothing, "a hello before's (the document before's)");
		AssertNext(Loading(null), Ready(9), Loading(null), Nothing, "nothing asked (a bye)");
		AssertNext(
			Loading(4, navigating: true), Ready(4), Loading(4, navigating: true, readyMeanwhile: true),
			Nothing);
		AssertNext(Loading(4, navigating: true), Ready(3), Loading(4, navigating: true), Nothing);
		// Astra, review of the migration, round 3: the document before, still there after the root's load ended without
		// a document, said ready; nor does an `about:` page count.
		AssertNext(Loading(4, document: false), Ready(4), Loading(4, document: false), Nothing);
		AssertNext(Shown(), Ready(9), Shown(), Nothing);
		AssertNext(Shown(navigating: true), Ready(5), Shown(navigating: true), Nothing);
		foreach (var state in BeforeADocument) AssertNext(state, Ready(9), state, Nothing);
	}

	[TestMethod]
	public void APageHelloCoversDropsWhatWasAskedAndAKeptReadyAndAsksAgain()
	{
		var hello = new WindowEvent.Hello();
		AssertNext(Shown(), hello, Loading(null), Hello);
		AssertNext(Shown(navigating: true), hello, Loading(null, navigating: true), Hello);
		AssertNext(Loading(4, navigating: true, readyMeanwhile: true), hello,
			Loading(null, navigating: true), Hello);
		AssertNext(Loading(4), hello, Loading(null), Hello);
		AssertNext(Loading(3, cutOff: true), hello, Loading(null, cutOff: true), Hello, "still cut off");
		foreach (var state in BeforeADocument.Where(state => state is not WindowState.Measuring))
			AssertNext(state, hello, state, Nothing);
	}

	[TestMethod]
	public void AHelloInAnotherVersionAndAByeCoverAndAskNothing()
	{
		foreach (var @event in new WindowEvent[] { new WindowEvent.ForeignHello(), new WindowEvent.Bye() })
		{
			AssertNext(Shown(), @event, Loading(null), Again);
			AssertNext(Shown(navigating: true), @event, Loading(null, navigating: true), Again);
			// A ready kept while a navigation away was under way is forgotten (Opus, Astra, Fable, review of the state
			// machine).
			AssertNext(Loading(4, navigating: true, readyMeanwhile: true), @event,
				Loading(null, navigating: true), Again);
			AssertNext(Loading(4), @event, Loading(null), Again);
			AssertNext(Loading(null), @event, Loading(null), Again);
			foreach (var state in BeforeADocument.Where(state => state is not WindowState.Measuring))
				AssertNext(state, @event, state, Nothing);
		}
	}

	[TestMethod]
	public void ANavigationEndingWithoutACommitShowsWhatWasReadyOnceNoneMayStillCommit()
	{
		AssertNext(Loading(4), Started, Loading(4, navigating: true), Nothing);
		AssertNext(Shown(), Started, Shown(navigating: true), Nothing);
		var kept = Loading(4, navigating: true, readyMeanwhile: true);
		AssertNext(kept, Ended, Shown(4), Nothing);
		// Another navigation may still commit (the latest, or a replaced one after the latest ended as a download): the
		// ready stays kept (Astra, review of the migration, round 10: the cover lifted, and rose again at its commit).
		AssertNext(kept, EndedUnsettled, kept, Nothing, "another navigation may still commit");
		// A navigation replacing the one under way keeps it: the page answers a hello once only (Astra, Fable, review of
		// the state machine: it stayed covered for good).
		AssertNext(kept, Started, kept, Nothing);
		AssertNext(Loading(4, navigating: true), Ended, Loading(4), Nothing);
		AssertNext(Loads, Ended, Loading(null, document: false), Nothing, "the root's load failed");
		AssertNext(Shown(navigating: true), Ended, Shown(), Nothing);
		foreach (var state in BeforeADocument.Where(state => state is not WindowState.Opening))
		{
			AssertNext(state, Started, state, Nothing);
			AssertNext(state, Ended, state, Nothing);
		}
	}

	[TestMethod]
	public void TheDocumentThereIsCutOffOnlyWhileCovered()
	{
		var cutOff = new WindowEvent.CutOff();
		AssertNext(Loading(4), cutOff, Loading(4, cutOff: true), Nothing);
		AssertNext(Loading(null, document: false), cutOff, Loading(null, document: false, cutOff: true), Nothing,
			"WebView2's error page too");
		// Shown, it said ready: nothing cut off.
		AssertNext(Shown(), cutOff, Shown(), Nothing);
		foreach (var state in BeforeADocument) AssertNext(state, cutOff, state, Nothing);
	}

	[TestMethod]
	public void TheWindowLostItsPiWhenTheLatestNavigationLeftNoDocumentOfThePiOrTheDocumentWasCutOff()
	{
		// A reload of a shown page whose Pi went away: the error page's commit, then the navigation's failed end.
		var state = Shown();
		foreach (var @event in new[] { Started, ErrorPage, Ended }) state = WindowStates.Next(state, @event).State;
		Assert.AreEqual(Loading(null, document: false), state);
		var unreachable = Ids(latestUnreachable: true);
		Assert.IsTrue(WindowStates.LostThePi(state, unreachable));
		// The error page asked (WebView2's never answers); the root's load failed with no commit.
		Assert.IsTrue(WindowStates.LostThePi(Loading(5, document: false), unreachable));
		var nothingCommitted = new NavigationIds();
		nothingCommitted.Started(1);
		nothingCommitted.Failed(1);
		nothingCommitted.Ended(1);
		Assert.IsTrue(WindowStates.LostThePi(Loading(null, document: false), nothingCommitted));
		// A replaced navigation not ended yet may still commit a document of the Pi: nothing signs in before it ended
		// (Astra, review of the migration, round 9).
		var replacedPending = new NavigationIds();
		replacedPending.Started(1);
		replacedPending.Started(2);
		replacedPending.Failed(2);
		replacedPending.Ended(2);
		Assert.IsFalse(WindowStates.LostThePi(Loading(null, document: false), replacedPending));
		replacedPending.Ended(1);
		Assert.IsTrue(WindowStates.LostThePi(Loading(null, document: false), replacedPending));
		// Another navigation's document of the Pi is there: asked and shown on its ready, not given up for a sign-in
		// (Astra, review of the migration, round 3).
		Assert.IsFalse(WindowStates.LostThePi(Loading(5), unreachable));
		Assert.IsFalse(WindowStates.LostThePi(Loading(null), unreachable));
		// A navigation that ends in a download, also with a status as if the Pi were gone, commits nothing: the document
		// stays, shown or covered.
		state = Loading(4);
		foreach (var @event in new[] { Started, Ended }) state = WindowStates.Next(state, @event).State;
		Assert.AreEqual(Loading(4), state);
		Assert.IsFalse(WindowStates.LostThePi(state, unreachable));
		Assert.IsFalse(WindowStates.LostThePi(Shown(), unreachable));
		// A document cut off: its own navigation failed (Astra, Opus, Fable, review of the numbers, rounds 2 to 4); not
		// while a navigation is under way, whose end decides.
		var settled = Ids(latestUnreachable: false);
		Assert.IsTrue(WindowStates.LostThePi(Loading(4, cutOff: true), unreachable));
		Assert.IsTrue(WindowStates.LostThePi(Loading(4, cutOff: true), settled));
		Assert.IsFalse(WindowStates.LostThePi(Loading(4, navigating: true, cutOff: true), settled));
		Assert.IsFalse(WindowStates.LostThePi(Loads, unreachable));
		// A failure that is no sign of a Pi gone (cancelled) leaves no document of the Pi covered, as before.
		Assert.IsFalse(WindowStates.LostThePi(Loading(null, document: false), settled));
		foreach (var before in BeforeADocument)
			Assert.IsFalse(WindowStates.LostThePi(before, unreachable), before.ToString());
	}

	[TestMethod]
	public void EachStateShowsItsDebugStringAndIndicator()
	{
		foreach (var (state, line, loads) in Table)
		{
			Assert.AreEqual(line, state.Describe());
			Assert.AreEqual(loads, state.Loads, state.ToString());
		}
	}

	[TestMethod]
	public void EachStateNamesThePiAndTheBridgeTrustsItOnlyOnceSignedIn()
	{
		foreach (var (state, _, _) in Table)
		{
			bool past = state is not (WindowState.Connecting or WindowState.WaitingForPi);
			Assert.AreEqual(past ? Pi : null, state.Pi, state.ToString());
			bool signedIn = state is WindowState.Measuring or WindowState.Loading or WindowState.Shown;
			Assert.AreEqual(signedIn ? Pi : null, state.TrustedOrigin, state.ToString());
			Assert.AreEqual(SigningIn.Contains(state), state.SigningIn, state.ToString());
		}
	}

	[TestMethod]
	public void NavigationsSettleOnceNoneMayStillCommitAndAFailureOfTheOneThatCommittedCutsTheDocumentOff()
	{
		var ids = new NavigationIds();
		Assert.IsFalse(ids.Settled, "none started: the load's still to come");
		ids.Started(1);
		ids.Started(2);
		Assert.IsFalse(ids.Failed(1), "nothing committed yet");
		Assert.IsFalse(ids.LatestUnreachable, "replaced by 2");
		// Settled once none may still commit: each leaves at its commit or its end (Astra, review of the migration,
		// rounds 9 and 10).
		ids.Ended(2);
		Assert.IsFalse(ids.Settled, "1 may still commit");
		ids.Committed(1);
		Assert.IsTrue(ids.Settled);
		ids = new NavigationIds();
		ids.Started(1);
		ids.Started(2);
		// Only a failure of the navigation that committed the document there cuts it off, also once it was replaced.
		Assert.IsFalse(ids.Failed(2), "nothing committed yet");
		Assert.IsTrue(ids.LatestUnreachable);
		ids.Committed(2);
		Assert.IsFalse(ids.Failed(1), "1 committed nothing");
		ids.Started(3);
		Assert.IsFalse(ids.LatestUnreachable, "3 is the latest now");
		Assert.IsTrue(ids.Failed(2), "2 committed it, 3 is the latest");
		Assert.IsFalse(ids.LatestUnreachable);
		ids.Committed(3);
		Assert.IsFalse(ids.Failed(2), "a new document");
		Assert.IsTrue(ids.Failed(3));
		ids.DocumentShown();
		Assert.IsFalse(ids.Failed(3), "shown: it said ready");
		// A load later (the page's process ended, a sign-in): navigation 4 is from before it, and one of its navigations
		// that never ends holds nothing back.
		ids.Started(4);
		Assert.IsTrue(ids.Pending);
		ids.Forget();
		Assert.IsFalse(ids.Pending);
		Assert.IsFalse(ids.Settled, "4 is from before the load");
		ids.Committed(4);
		ids.Forget();
		Assert.IsFalse(ids.Failed(4), "committed before the load");
		Assert.IsFalse(ids.LatestUnreachable, "4 is from before the load");
	}
}
