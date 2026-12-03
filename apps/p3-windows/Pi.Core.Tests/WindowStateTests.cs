// The window's states and their transitions (WindowState.cs), event by event as the macOS app's: signing in, waiting
// for a Pi and measuring before the first load; a commit covers the new document and has the app say hello, the
// window's document only for the latest navigation (a replaced navigation's or an error page's is not, and a ready kept
// is dropped); the hello's number is what a ready must reach, and the pointer is given again; a ready with that number
// or a later one shows the document there and makes it the window's (also another navigation's), an older one or one
// with nothing asked shows nothing; a ready during a navigation away is kept and shows the document when the latest
// navigation ends without a commit, also when another replaced the first; a page hello covers and has the app say hello
// again, a hello in another version and a bye cover and ask nothing (both drop what was asked and a ready kept); a
// document a replaced navigation left there becomes the window's, its ask kept, once no navigation is under way; the
// window lost its Pi, and signs in again, once no navigation is under way, when the latest navigation failed as if the
// Pi were gone and left no document of the window's, or when the document there was cut off before it was shown; a
// download does not itself sign in; each reachable state's debug string and progress indicator, in the macOS app's
// words; the owner link is in no state's or event's text; and which navigation counts (NavigationIds.cs): the latest of
// this sign-in, none of an earlier one, whether the navigation that committed the document there failed before it was
// shown, and whether that document can be asked again (committed since the sign-in, no error page). The shared traces:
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

	/// <summary>A loading state: the window's document if <paramref name="counts"/>, the hello awaited.</summary>
	static WindowState Loading(bool counts, long? asked, bool navigating = false, bool readyMeanwhile = false) =>
		new WindowState.Loading(Pi, counts, asked,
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
		(Loading(false, null), "loading: no document", true),
		(Loading(false, null, navigating: true), "loading: no document, navigating", true),
		(Loading(false, 3), "loading: no document, asked 3", true),
		(Loading(true, null), "loading: document", true),
		(Loading(true, 5), "loading: document, asked 5", true),
		(Loading(true, 5, navigating: true), "loading: document, asked 5, navigating", true),
		(
			Loading(true, 5, navigating: true, readyMeanwhile: true),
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
	/// Navigation ids where navigation 1 committed the document there (WebView2's error page unless
	/// <paramref name="piDocument"/>) and 2 is the latest; navigation 2 failed as if the Pi were gone if
	/// <paramref name="latestUnreachable"/>, navigation 1 if <paramref name="cutOff"/>.
	/// </summary>
	static NavigationIds Ids(bool latestUnreachable, bool cutOff, bool piDocument = true)
	{
		var ids = new NavigationIds();
		ids.Started(1);
		ids.Committed(1, piDocument);
		ids.Started(2);
		if (cutOff) ids.Failed(1);
		if (latestUnreachable) ids.Failed(2);
		return ids;
	}

	static readonly WindowEvent Started = new WindowEvent.NavigationStarted();
	static readonly WindowEvent Ended = new WindowEvent.NavigationEnded(Replaced: false);
	static readonly WindowEvent Replaced = new WindowEvent.NavigationEnded(Replaced: true);

	[TestMethod]
	public void SigningInWaitsForAPiAndMeasuresTheWindowBeforeTheFirstLoad()
	{
		foreach (var (state, _, _) in Table)
			AssertNext(state, new WindowEvent.SignInStarted(), new WindowState.SigningIn(), Again);
		AssertNext(new WindowState.SigningIn(), new WindowEvent.NoPi(), new WindowState.WaitingForPi(), Nothing);
		AssertNext(new WindowState.WaitingForPi(), new WindowEvent.NoPi(), new WindowState.WaitingForPi(), Nothing);
		AssertNext(new WindowState.WaitingForPi(), new WindowEvent.SignedIn(Pi, Link, AlreadyMeasured: false), Measuring,
			Nothing);
		AssertNext(
			Measuring, new WindowEvent.Measured(), Loading(false, null, navigating: true), [new WindowEffect.Load(Link)]);
		AssertNext(new WindowState.SigningIn(), new WindowEvent.SignedIn(Pi, Link, AlreadyMeasured: true),
			Loading(false, null, navigating: true), [new WindowEffect.Load(Link)]);
		// A measurement anywhere else loads nothing.
		foreach (var (state, _, _) in Table.Where(row => row.State != Measuring))
			AssertNext(state, new WindowEvent.Measured(), state, Nothing);
	}

	[TestMethod]
	public void ACommitOfTheLatestNavigationCoversTheWindowsNewDocumentAndAsksIt()
	{
		WindowState[] states =
		[
			Loading(false, null, navigating: true), Loading(true, 3, navigating: true, readyMeanwhile: true), Shown(),
			Shown(navigating: true), Loading(false, 2),
		];
		foreach (var state in states) AssertNext(state, new WindowEvent.Committed(true), Loading(true, null), Hello);
		// The document of a sign-in given up, or an `about:` page before the sign-in answered: the window keeps signing
		// in, and nothing is asked.
		foreach (var state in BeforeADocument) AssertNext(state, new WindowEvent.Committed(true), state, Nothing);
	}

	[TestMethod]
	public void AReplacedNavigationsCommitOrAnErrorPageIsNoDocumentOfTheWindowsAndItsEndChangesNothing()
	{
		var commit = new WindowEvent.Committed(false);
		// The latest navigation is still under way: its end still counts; a ready kept is dropped. Asked all the same: a
		// document that stays is adopted later.
		AssertNext(Loading(true, 3, navigating: true, readyMeanwhile: true), commit,
			Loading(false, null, navigating: true), Hello);
		AssertNext(Shown(navigating: true), commit, Loading(false, null, navigating: true), Hello);
		AssertNext(Shown(), commit, Loading(false, null), Hello);
		AssertNext(Loading(true, 4), commit, Loading(false, null), Hello);
		AssertNext(Loading(false, null, navigating: true), commit, Loading(false, null, navigating: true), Hello);
		foreach (var state in BeforeADocument) AssertNext(state, commit, state, Nothing);
		foreach (var (state, _, _) in Table) AssertNext(state, Replaced, state, Nothing);
	}

	[TestMethod]
	public void TheHelloSentIsWhatAReadyMustReachAndThePointerIsGivenAgain()
	{
		var said = new WindowEvent.Said(7);
		AssertNext(Loading(true, null), said, Loading(true, 7), Again);
		AssertNext(Loading(false, 3, navigating: true), said, Loading(false, 7, navigating: true), Again);
		AssertNext(Shown(), said, Shown(), Again, "asked again after a failed script: still shown");
		foreach (var state in BeforeADocument) AssertNext(state, said, state, Nothing);
	}

	[TestMethod]
	public void AReadyWithTheLatestHellosNumberOrALaterOneShowsTheDocumentThereAsTheWindows()
	{
		AssertNext(Loading(true, 4), Ready(4), Shown(), Nothing);
		AssertNext(Loading(true, 4), Ready(9), Shown(), Nothing, "later values of the same document");
		AssertNext(Loading(true, 4), Ready(3), Loading(true, 4), Nothing, "a hello before's (the document before's)");
		AssertNext(Loading(true, null), Ready(9), Loading(true, null), Nothing, "nothing asked (a bye)");
		AssertNext(
			Loading(true, 4, navigating: true), Ready(4), Loading(true, 4, navigating: true, readyMeanwhile: true),
			Nothing);
		// Another navigation's document that answered the latest hello is the window's: shown, or kept while the latest
		// is under way (Astra, review of the migration, round 3: dropped, then given up when the latest failed).
		AssertNext(Loading(false, 4), Ready(4), Shown(), Nothing);
		AssertNext(
			Loading(false, 4, navigating: true), Ready(4), Loading(true, 4, navigating: true, readyMeanwhile: true),
			Nothing);
		AssertNext(Loading(false, 4, navigating: true), Ready(3), Loading(false, 4, navigating: true), Nothing);
		AssertNext(Shown(), Ready(9), Shown(), Nothing);
		AssertNext(Shown(navigating: true), Ready(5), Shown(navigating: true), Nothing);
		foreach (var state in BeforeADocument) AssertNext(state, Ready(9), state, Nothing);
	}

	[TestMethod]
	public void APageHelloCoversDropsWhatWasAskedAndAKeptReadyAndAsksAgain()
	{
		var hello = new WindowEvent.Hello();
		AssertNext(Shown(), hello, Loading(true, null), Hello);
		AssertNext(Shown(navigating: true), hello, Loading(true, null, navigating: true), Hello);
		AssertNext(Loading(true, 4, navigating: true, readyMeanwhile: true), hello,
			Loading(true, null, navigating: true), Hello);
		AssertNext(Loading(true, 4), hello, Loading(true, null), Hello);
		AssertNext(Loading(false, 3), hello, Loading(false, null), Hello);
		foreach (var state in BeforeADocument) AssertNext(state, hello, state, Nothing);
	}

	[TestMethod]
	public void AHelloInAnotherVersionAndAByeCoverAndAskNothing()
	{
		foreach (var @event in new WindowEvent[] { new WindowEvent.ForeignHello(), new WindowEvent.Bye() })
		{
			AssertNext(Shown(), @event, Loading(true, null), Again);
			AssertNext(Shown(navigating: true), @event, Loading(true, null, navigating: true), Again);
			// A ready kept while a navigation away was under way is forgotten (Opus, Astra, Fable, review of the state
			// machine).
			AssertNext(Loading(true, 4, navigating: true, readyMeanwhile: true), @event,
				Loading(true, null, navigating: true), Again);
			AssertNext(Loading(true, 4), @event, Loading(true, null), Again);
			AssertNext(Loading(false, null), @event, Loading(false, null), Again);
			foreach (var state in BeforeADocument) AssertNext(state, @event, state, Nothing);
		}
	}

	[TestMethod]
	public void ANavigationEndingWithoutACommitShowsWhatWasReadyAlsoWhenAnotherReplacedIt()
	{
		AssertNext(Loading(true, 4), Started, Loading(true, 4, navigating: true), Nothing);
		AssertNext(Shown(), Started, Shown(navigating: true), Nothing);
		var kept = Loading(true, 4, navigating: true, readyMeanwhile: true);
		AssertNext(kept, Ended, Shown(), Nothing);
		AssertNext(kept, Replaced, kept, Nothing, "another navigation is under way");
		// A navigation replacing the one under way keeps it: the page answers a hello once only (Astra, Fable, review of
		// the state machine: it stayed covered for good).
		AssertNext(kept, Started, kept, Nothing);
		AssertNext(Loading(true, 4, navigating: true), Ended, Loading(true, 4), Nothing);
		AssertNext(
			Loading(false, null, navigating: true), Ended, Loading(false, null), Nothing, "the owner link's load failed");
		AssertNext(Shown(navigating: true), Ended, Shown(), Nothing);
		foreach (var state in BeforeADocument)
		{
			AssertNext(state, Started, state, Nothing);
			AssertNext(state, Ended, state, Nothing);
		}
	}

	[TestMethod]
	public void TheWindowLostItsPiWhenTheLatestNavigationLeftNoDocumentOfItsOwnOrTheDocumentWasCutOff()
	{
		// A reload of a shown page whose Pi went away: the error page's commit, then the navigation's failed end.
		var state = Shown();
		foreach (var @event in new[] { Started, new WindowEvent.Committed(false), Ended })
			state = WindowStates.Next(state, @event).State;
		Assert.AreEqual(Loading(false, null), state);
		var noPiDocument = Ids(latestUnreachable: true, cutOff: false, piDocument: false);
		Assert.IsTrue(WindowStates.LostThePi(state, noPiDocument));
		// The error page asked (WebView2's never answers); the owner link's load failed with no commit.
		Assert.IsTrue(WindowStates.LostThePi(Loading(false, 5), noPiDocument));
		var nothingCommitted = new NavigationIds();
		nothingCommitted.Started(1);
		nothingCommitted.Failed(1);
		Assert.IsTrue(WindowStates.LostThePi(Loading(false, null), nothingCommitted));
		// Another navigation's document of the Pi is there: adopted and asked, not given up for a sign-in (Astra, review
		// of the migration, round 3).
		Assert.IsFalse(WindowStates.LostThePi(Loading(false, 5), Ids(latestUnreachable: true, cutOff: false)));
		// A navigation that ends in a download, also with a status as if the Pi were gone, commits nothing: the document
		// stays, shown or covered.
		state = Loading(true, 4);
		foreach (var @event in new[] { Started, Ended }) state = WindowStates.Next(state, @event).State;
		Assert.AreEqual(Loading(true, 4), state);
		Assert.IsFalse(WindowStates.LostThePi(state, Ids(latestUnreachable: true, cutOff: false)));
		Assert.IsFalse(WindowStates.LostThePi(Loading(true, null), Ids(latestUnreachable: true, cutOff: false)));
		Assert.IsFalse(WindowStates.LostThePi(Shown(), Ids(latestUnreachable: true, cutOff: false)));
		// A document cut off: its own navigation failed (Astra, Opus, Fable, review of the numbers, rounds 2 to 4); not
		// while a navigation is under way, whose end decides.
		Assert.IsTrue(WindowStates.LostThePi(Loading(true, 4), Ids(latestUnreachable: true, cutOff: true)));
		Assert.IsTrue(WindowStates.LostThePi(Loading(true, 4), Ids(latestUnreachable: false, cutOff: true)));
		Assert.IsFalse(
			WindowStates.LostThePi(Loading(true, 4, navigating: true), Ids(latestUnreachable: false, cutOff: true)));
		Assert.IsFalse(
			WindowStates.LostThePi(Loading(false, null, navigating: true), Ids(latestUnreachable: true, cutOff: false)));
		// It said ready before: it is on screen and stays.
		Assert.IsFalse(WindowStates.LostThePi(Shown(), Ids(latestUnreachable: false, cutOff: true)));
		// A failure that is no sign of a Pi gone (cancelled) leaves no document of the Pi covered, as before.
		Assert.IsFalse(
			WindowStates.LostThePi(Loading(false, null), Ids(latestUnreachable: false, cutOff: false, piDocument: false)));
		foreach (var before in BeforeADocument)
			Assert.IsFalse(WindowStates.LostThePi(before, Ids(latestUnreachable: true, cutOff: true)), before.ToString());
	}

	[TestMethod]
	public void ADocumentAReplacedNavigationLeftIsAdoptedOnceNoNavigationIsUnderWayItsAskKept()
	{
		var adopted = new WindowEvent.Adopted();
		// What was asked stays asked, also nothing after a bye: adopting reopens no handshake the page ended (Astra,
		// review of the migration, round 4).
		AssertNext(Loading(false, null), adopted, Loading(true, null), Nothing);
		AssertNext(Loading(false, 3), adopted, Loading(true, 3), Nothing);
		// Anywhere else nothing changes: a navigation under way decides, the window's document is its own already.
		WindowState[] others = [.. Table.Select(row => row.State).Where(state =>
			state is not WindowState.Loading { Counts: false, Navigation: NavigationState.None })];
		foreach (var state in others) AssertNext(state, adopted, state, Nothing);
		// Asked only with no navigation under way, no document of the window's there, and a document a navigation of
		// this sign-in committed.
		var askable = new NavigationIds();
		askable.Started(1);
		askable.Started(2);
		askable.Committed(1, piDocument: true);
		Assert.IsTrue(WindowStates.Adopts(Loading(false, null), askable));
		Assert.IsTrue(WindowStates.Adopts(Loading(false, 3), askable));
		Assert.IsFalse(WindowStates.Adopts(Loading(false, null, navigating: true), askable));
		Assert.IsFalse(WindowStates.Adopts(Loading(true, 4), askable));
		Assert.IsFalse(WindowStates.Adopts(Shown(), askable));
		foreach (var before in BeforeADocument) Assert.IsFalse(WindowStates.Adopts(before, askable));
		Assert.IsFalse(WindowStates.Adopts(Loading(false, null), new NavigationIds()), "nothing committed");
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
		ids.Started(1);
		ids.Started(2);
		Assert.IsFalse(ids.IsLatest(1), "replaced by 2");
		Assert.IsTrue(ids.IsLatest(2));
		// Only a failure of the navigation that committed the document there cuts it off, also once it was replaced.
		ids.Failed(2);
		Assert.IsFalse(ids.DocumentCutOff, "nothing committed yet");
		Assert.IsTrue(ids.LatestUnreachable);
		ids.Committed(2, piDocument: true);
		ids.Failed(1);
		Assert.IsFalse(ids.DocumentCutOff, "1 committed nothing");
		ids.Started(3);
		Assert.IsFalse(ids.LatestUnreachable, "3 is the latest now");
		ids.Failed(2);
		Assert.IsTrue(ids.DocumentCutOff, "2 committed it, 3 is the latest");
		Assert.IsFalse(ids.LatestUnreachable);
		ids.Committed(3, piDocument: true);
		Assert.IsFalse(ids.DocumentCutOff, "a new document");
		ids.Failed(3);
		Assert.IsTrue(ids.DocumentCutOff);
		ids.DocumentShown();
		Assert.IsFalse(ids.DocumentCutOff, "shown");
		ids.Failed(3);
		Assert.IsFalse(ids.DocumentCutOff, "shown: it said ready");
		// A sign-in later (the page's process ended): navigation 3 is an earlier sign-in's.
		ids.Forget();
		Assert.IsFalse(ids.IsLatest(3));
		Assert.IsFalse(ids.DocumentCutOff);
		Assert.IsFalse(ids.LatestUnreachable);
	}

	[TestMethod]
	public void ADocumentCommittedSinceTheSignInThatIsNoErrorPageCanBeAskedAgain()
	{
		var ids = new NavigationIds();
		Assert.IsFalse(ids.DocumentAskable, "nothing committed");
		ids.Started(1);
		ids.Committed(1, piDocument: true);
		Assert.IsTrue(ids.DocumentAskable);
		ids.Committed(1, piDocument: false);
		Assert.IsFalse(ids.DocumentAskable, "an error page never answers");
		ids.Committed(1, piDocument: true);
		ids.Forget();
		Assert.IsFalse(ids.DocumentAskable, "the sign-in before's document");
		// Astra, review of the migration, round 2: one an earlier sign-in started that commits since is the Pi's too.
		ids.Committed(2, piDocument: true);
		Assert.IsTrue(ids.DocumentAskable, "2 started before the sign-in");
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
