// The window's states and their transitions (WindowState.cs), event by event as the macOS app's: signing in, waiting
// for a Pi and measuring before the first load; a commit covers the new document and has the app say hello, and ends
// the wait once no navigation may still commit (a commit while one may leaves it under way, and a ready kept is
// dropped); whether a document of the Pi is there (committed since the sign-in on its origin, by whichever navigation;
// no error page, no `about:` page); the hello's number is what a ready must reach, and the pointer is given again; a
// ready with that number or a later one shows the document of the Pi there, an older one, one with nothing asked or one
// with no document of the Pi there shows nothing; a ready during a navigation away is kept and shows the document once
// no navigation may still commit, also when another replaced the first; a page hello covers and has the app say hello
// again, a hello in another version and a bye cover and ask nothing (both drop what was asked and a ready kept); the
// window lost its Pi, and signs in again, once no navigation may still commit, when the latest navigation failed as if
// the Pi were gone and left no document of the Pi, or when the document there was cut off before it was shown; a
// download does not itself sign in; each reachable state's debug string and progress indicator, in the macOS app's
// words; the owner link is in no state's or event's text; and what is known of the navigations (NavigationIds.cs):
// which of this sign-in's may still commit and when they settled, none of an earlier one's, whether the latest failed,
// and whether the navigation that committed the document there failed before it was shown. The shared traces:
// ConformanceTests; the events in the order WebView2 raises them, through the production glue: PageModelTests.
using Pi.Core;

namespace Pi.Core.Tests;

[TestClass]
public sealed class WindowStateTests
{
	static readonly Uri Pi = new("https://pi-stand-in.example");
	static readonly Uri Link = new("https://pi-stand-in.example/stand-in.html");
	static readonly WindowEffect[] Hello = [new WindowEffect.Hello()];
	static readonly WindowEffect[] Again = [new WindowEffect.GiveAgain()];
	static readonly WindowEffect[] Nothing = [];

	/// <summary>A loading state: a document of the Pi there unless not <paramref name="document"/>.</summary>
	static WindowState Loading(
		long? asked, bool navigating = false, bool readyMeanwhile = false, bool document = true) =>
		new WindowState.Loading(Pi, document, asked,
			navigating ? new NavigationState.UnderWay(readyMeanwhile) : new NavigationState.None());

	/// <summary>A shown state.</summary>
	static WindowState Shown(bool navigating = false) => new WindowState.Shown(Pi, navigating);

	static readonly WindowState Measuring = new WindowState.Measuring(Pi, Link);

	/// <summary>The states before a document: signing in, waiting for a Pi, measuring.</summary>
	static readonly WindowState[] BeforeADocument =
		[new WindowState.SigningIn(), new WindowState.WaitingForPi(), Measuring];

	/// <summary>
	/// Every state the transitions reach, with its debug string and whether the cover shows a progress indicator in it.
	/// </summary>
	static readonly (WindowState State, string Line, bool Loads)[] Table =
	[
		(new WindowState.SigningIn(), "signing in", true),
		(new WindowState.WaitingForPi(), "waiting for Pi", false),
		(Measuring, "measuring the window", true),
		(Loading(null, document: false), "loading: no document", true),
		(Loading(null, navigating: true, document: false), "loading: no document, navigating", true),
		(Loading(3, document: false), "loading: no document, asked 3", true),
		(Loading(null), "loading: document", true),
		(Loading(5), "loading: document, asked 5", true),
		(Loading(5, navigating: true), "loading: document, asked 5, navigating", true),
		(
			Loading(5, navigating: true, readyMeanwhile: true),
			"loading: document, asked 5, navigating, ready meanwhile", true),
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
	/// Pi were gone if <paramref name="latestUnreachable"/>, navigation 1 if <paramref name="cutOff"/>.
	/// </summary>
	static NavigationIds Ids(bool latestUnreachable, bool cutOff)
	{
		var ids = new NavigationIds();
		ids.Started(1);
		ids.Committed(1);
		ids.Started(2);
		if (cutOff) ids.Failed(1);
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
	static readonly WindowEvent Replaced = new WindowEvent.NavigationEnded(Settled: false);

	/// <summary>A document of the Pi, and no navigation may still commit (the latest's, as a rule).</summary>
	static readonly WindowEvent LatestsDocument = new WindowEvent.Committed(PiDocument: true, Settled: true);

	/// <summary>A document of the Pi while another navigation may still commit (a replaced one's, as a rule).</summary>
	static readonly WindowEvent ReplacedsDocument = new WindowEvent.Committed(PiDocument: true, Settled: false);

	/// <summary>
	/// WebView2's error page or an <c>about:</c> page while another navigation may still commit.
	/// </summary>
	static readonly WindowEvent ErrorPage = new WindowEvent.Committed(PiDocument: false, Settled: false);

	[TestMethod]
	public void SigningInWaitsForAPiAndMeasuresTheWindowBeforeTheFirstLoad()
	{
		foreach (var (state, _, _) in Table)
			AssertNext(state, new WindowEvent.SignInStarted(), new WindowState.SigningIn(), Again);
		AssertNext(new WindowState.SigningIn(), new WindowEvent.NoPi(), new WindowState.WaitingForPi(), Nothing);
		AssertNext(new WindowState.WaitingForPi(), new WindowEvent.NoPi(), new WindowState.WaitingForPi(), Nothing);
		AssertNext(new WindowState.WaitingForPi(), new WindowEvent.SignedIn(Pi, Link, AlreadyMeasured: false), Measuring,
			Nothing);
		var loads = Loading(null, navigating: true, document: false);
		AssertNext(Measuring, new WindowEvent.Measured(), loads, [new WindowEffect.Load(Link)]);
		AssertNext(new WindowState.SigningIn(), new WindowEvent.SignedIn(Pi, Link, AlreadyMeasured: true), loads,
			[new WindowEffect.Load(Link)]);
		// A measurement anywhere else loads nothing.
		foreach (var (state, _, _) in Table.Where(row => row.State != Measuring))
			AssertNext(state, new WindowEvent.Measured(), state, Nothing);
	}

	[TestMethod]
	public void ARefusedLoadLeavesNoNavigationUnderWay()
	{
		// Astra, review of the migration, round 8: the owner link's navigation, never started, was waited for.
		var refused = new WindowEvent.LoadRefused();
		AssertNext(Loading(null, navigating: true, document: false), refused, Loading(null, document: false), Nothing);
		foreach (var state in BeforeADocument) AssertNext(state, refused, state, Nothing);
	}

	[TestMethod]
	public void ACommitWithNoNavigationThatMayStillCommitCoversTheNewDocumentAsksItAndEndsTheWait()
	{
		WindowState[] states =
		[
			Loading(null, navigating: true, document: false), Loading(3, navigating: true, readyMeanwhile: true),
			Shown(), Shown(navigating: true), Loading(2),
		];
		foreach (var state in states) AssertNext(state, LatestsDocument, Loading(null), Hello);
		// The document of a sign-in given up, or an `about:` page before the sign-in answered: the window keeps signing
		// in, and nothing is asked.
		foreach (var state in BeforeADocument) AssertNext(state, LatestsDocument, state, Nothing);
	}

	[TestMethod]
	public void ACommitWhileAnotherNavigationMayStillCommitLeavesItUnderWayAndAnEndBeforeItsChangesNothing()
	{
		// Another navigation may still commit (the latest, or a replaced one): its commit or end decides; a ready kept is
		// dropped. Asked all the same: a document of the Pi that stays answers it.
		foreach (var (commit, document) in new[] { (ReplacedsDocument, true), (ErrorPage, false) })
		{
			AssertNext(Loading(3, navigating: true, readyMeanwhile: true), commit,
				Loading(null, navigating: true, document: document), Hello);
			AssertNext(Shown(navigating: true), commit, Loading(null, navigating: true, document: document), Hello);
			AssertNext(Shown(), commit, Loading(null, document: document), Hello);
			AssertNext(Loading(4), commit, Loading(null, document: document), Hello);
			AssertNext(Loading(null, navigating: true, document: false), commit,
				Loading(null, navigating: true, document: document), Hello);
			foreach (var state in BeforeADocument) AssertNext(state, commit, state, Nothing);
		}
		// An `about:` page with no navigation that may still commit: no document of the Pi, and the wait is over.
		AssertNext(Loading(null, navigating: true), new WindowEvent.Committed(PiDocument: false, Settled: true),
			Loading(null, document: false), Hello);
		foreach (var (state, _, _) in Table) AssertNext(state, Replaced, state, Nothing);
	}

	[TestMethod]
	public void ADocumentOfThePiIsOneCommittedSinceTheSignInWhicheverNavigationCommittedIt()
	{
		// The owner link loads: nothing of the Pi there yet.
		var state = WindowStates.Next(Measuring, new WindowEvent.Measured()).State;
		Assert.IsFalse(((WindowState.Loading)state).Document);
		// Astra, review of the migration, round 2: one an earlier sign-in's navigation commits since is the Pi's too.
		state = WindowStates.Next(state, ReplacedsDocument).State;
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
		AssertNext(Loading(4), Ready(4), Shown(), Nothing);
		AssertNext(Loading(4), Ready(9), Shown(), Nothing, "later values of the same document");
		AssertNext(Loading(4), Ready(3), Loading(4), Nothing, "a hello before's (the document before's)");
		AssertNext(Loading(null), Ready(9), Loading(null), Nothing, "nothing asked (a bye)");
		AssertNext(
			Loading(4, navigating: true), Ready(4), Loading(4, navigating: true, readyMeanwhile: true),
			Nothing);
		AssertNext(Loading(4, navigating: true), Ready(3), Loading(4, navigating: true), Nothing);
		// Astra, review of the migration, round 3: the document of the sign-in before, still there after the owner
		// link's load ended without a document, said ready; nor does an `about:` page count.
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
		AssertNext(Loading(3), hello, Loading(null), Hello);
		foreach (var state in BeforeADocument) AssertNext(state, hello, state, Nothing);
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
			foreach (var state in BeforeADocument) AssertNext(state, @event, state, Nothing);
		}
	}

	[TestMethod]
	public void ANavigationEndingWithoutACommitShowsWhatWasReadyOnceNoneMayStillCommit()
	{
		AssertNext(Loading(4), Started, Loading(4, navigating: true), Nothing);
		AssertNext(Shown(), Started, Shown(navigating: true), Nothing);
		var kept = Loading(4, navigating: true, readyMeanwhile: true);
		AssertNext(kept, Ended, Shown(), Nothing);
		// Another navigation may still commit (the latest, or a replaced one after the latest ended as a download): the
		// ready stays kept (Astra, review of the migration, round 10: the cover lifted, and rose again at its commit).
		AssertNext(kept, Replaced, kept, Nothing, "another navigation may still commit");
		// A navigation replacing the one under way keeps it: the page answers a hello once only (Astra, Fable, review of
		// the state machine: it stayed covered for good).
		AssertNext(kept, Started, kept, Nothing);
		AssertNext(Loading(4, navigating: true), Ended, Loading(4), Nothing);
		AssertNext(Loading(null, navigating: true, document: false), Ended, Loading(null, document: false), Nothing,
			"the owner link's load failed");
		AssertNext(Shown(navigating: true), Ended, Shown(), Nothing);
		foreach (var state in BeforeADocument)
		{
			AssertNext(state, Started, state, Nothing);
			AssertNext(state, Ended, state, Nothing);
		}
	}

	[TestMethod]
	public void TheWindowLostItsPiWhenTheLatestNavigationLeftNoDocumentOfThePiOrTheDocumentWasCutOff()
	{
		// A reload of a shown page whose Pi went away: the error page's commit, then the navigation's failed end.
		var state = Shown();
		foreach (var @event in new[] { Started, ErrorPage, Ended }) state = WindowStates.Next(state, @event).State;
		Assert.AreEqual(Loading(null, document: false), state);
		var unreachable = Ids(latestUnreachable: true, cutOff: false);
		Assert.IsTrue(WindowStates.LostThePi(state, unreachable));
		// The error page asked (WebView2's never answers); the owner link's load failed with no commit.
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
		Assert.IsTrue(WindowStates.LostThePi(Loading(4), Ids(latestUnreachable: true, cutOff: true)));
		Assert.IsTrue(WindowStates.LostThePi(Loading(4), Ids(latestUnreachable: false, cutOff: true)));
		Assert.IsFalse(
			WindowStates.LostThePi(Loading(4, navigating: true), Ids(latestUnreachable: false, cutOff: true)));
		Assert.IsFalse(WindowStates.LostThePi(Loading(null, navigating: true, document: false), unreachable));
		// It said ready before: it is on screen and stays.
		Assert.IsFalse(WindowStates.LostThePi(Shown(), Ids(latestUnreachable: false, cutOff: true)));
		// A failure that is no sign of a Pi gone (cancelled) leaves no document of the Pi covered, as before.
		Assert.IsFalse(
			WindowStates.LostThePi(Loading(null, document: false), Ids(latestUnreachable: false, cutOff: false)));
		foreach (var before in BeforeADocument)
			Assert.IsFalse(WindowStates.LostThePi(before, Ids(latestUnreachable: true, cutOff: true)), before.ToString());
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
	public void OnlyTheLatestNavigationOfThisSignInCountsAndAFailureOfTheOneThatCommittedCutsTheDocumentOff()
	{
		var ids = new NavigationIds();
		Assert.IsFalse(ids.Settled, "none started: the owner link's still to come");
		ids.Started(1);
		ids.Started(2);
		ids.Failed(1);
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
		ids.Failed(2);
		Assert.IsFalse(ids.DocumentCutOff, "nothing committed yet");
		Assert.IsTrue(ids.LatestUnreachable);
		ids.Committed(2);
		ids.Failed(1);
		Assert.IsFalse(ids.DocumentCutOff, "1 committed nothing");
		ids.Started(3);
		Assert.IsFalse(ids.LatestUnreachable, "3 is the latest now");
		ids.Failed(2);
		Assert.IsTrue(ids.DocumentCutOff, "2 committed it, 3 is the latest");
		Assert.IsFalse(ids.LatestUnreachable);
		ids.Committed(3);
		Assert.IsFalse(ids.DocumentCutOff, "a new document");
		ids.Failed(3);
		Assert.IsTrue(ids.DocumentCutOff);
		ids.DocumentShown();
		Assert.IsFalse(ids.DocumentCutOff, "shown");
		ids.Failed(3);
		Assert.IsFalse(ids.DocumentCutOff, "shown: it said ready");
		// A sign-in later (the page's process ended): navigation 3 is an earlier sign-in's, and one of its navigations
		// that never ends holds nothing back.
		Assert.IsTrue(ids.Pending);
		ids.Forget();
		Assert.IsFalse(ids.Pending);
		Assert.IsFalse(ids.Settled, "3 is no navigation of this sign-in");
		ids.Failed(3);
		Assert.IsFalse(ids.LatestUnreachable, "3 is an earlier sign-in's");
		Assert.IsFalse(ids.DocumentCutOff);
		Assert.IsFalse(ids.LatestUnreachable);
	}

	[TestMethod]
	public void NoStateOrEventSaysTheOwnerLinkInItsText()
	{
		var link = new Uri("https://pi-stand-in.example/stand-in.html?secret=owner");
		object[] carriers =
		[
			new WindowState.Measuring(Pi, link), new WindowEvent.SignedIn(Pi, link, AlreadyMeasured: true),
			new WindowEffect.Load(link), new PiConnection(Pi, link),
		];
		foreach (var carrier in carriers)
			Assert.IsFalse(carrier.ToString()!.Contains("secret", StringComparison.Ordinal), carrier.GetType().Name);
	}
}
