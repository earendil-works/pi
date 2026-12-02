// The window's states and their transitions (WindowState.cs), event by event as the macOS app's: signing in, waiting
// for a Pi and measuring before the first load; a commit of the latest navigation, which starts a covered document
// numbered by the values sent to it again and clears the controls; a ready with that number or a later one shows the
// document, an older number (the first values' 0 included) nothing (one in another version never comes: the parse
// drops it, HostBridgeTests); a ready during a navigation away from the document is kept and shows it when the
// latest navigation ends without a commit, also when another one replaced the first, and is dropped by a commit or a
// hello in another version; a hello in another version covers a shown page, one in the app's changes nothing; the
// page's controls count only with the current document's number or a later one; a replaced navigation's commit gives
// no number and its end changes the state in nothing (an error page's commit gives none either: PageModel); a document
// a replaced navigation left there is numbered when it is asked again, once no navigation is under way; the window
// lost its Pi, and signs in again, once no navigation is under way, when the latest navigation failed as if the Pi
// were gone and left no numbered document, or when the document there was cut off before it was shown; a download
// does not itself sign in; each reachable state's debug string and progress indicator, in the macOS app's words; the
// owner link is in no state's or event's text; and which navigation counts (NavigationIds.cs): the latest of this
// sign-in, none of an earlier one, whether the navigation that committed the document there failed before it was
// shown, and whether that document can be asked again. The events in the order WebView2 raises them, through the
// production glue: PageModelTests.
using Pi.Core;

namespace Pi.Core.Tests;

[TestClass]
public sealed class WindowStateTests
{
	static readonly Uri Pi = new("https://pi-stand-in.example");
	static readonly Uri Link = new("https://pi-stand-in.example/index.html");
	static readonly WindowEffect[] Clear = [new WindowEffect.ClearControls()];
	static readonly WindowEffect[] Nothing = [];

	/// <summary>A loading state.</summary>
	static WindowState Loading(long? document, bool navigating = false, bool readyMeanwhile = false) =>
		new WindowState.Loading(Pi, document,
			navigating ? new NavigationState.UnderWay(readyMeanwhile) : new NavigationState.None());

	/// <summary>A shown state.</summary>
	static WindowState Shown(long document, bool navigating = false) => new WindowState.Shown(Pi, document, navigating);

	static readonly WindowState Measuring = new WindowState.Measuring(Pi, Link);

	/// <summary>The states before a document: signing in, waiting for a Pi, measuring.</summary>
	static readonly WindowState[] BeforeADocument =
		[new WindowState.SigningIn(), new WindowState.WaitingForPi(), Measuring];

	/// <summary>
	/// Every state the transitions reach, with whether it takes the page's controls numbered 5, its debug string and
	/// whether the cover shows a progress indicator in it.
	/// </summary>
	static readonly (WindowState State, bool Controls, string Line, bool Loads)[] Table =
	[
		(new WindowState.SigningIn(), false, "signing in", true),
		(new WindowState.WaitingForPi(), false, "waiting for Pi", false),
		(Measuring, false, "measuring the window", true),
		(Loading(null), false, "loading: no document", true),
		(Loading(null, navigating: true), false, "loading: no document, navigating", true),
		(Loading(5), true, "loading: document 5", true),
		(Loading(6), false, "loading: document 6", true),
		(Loading(5, navigating: true), true, "loading: document 5, navigating", true),
		(
			Loading(5, navigating: true, readyMeanwhile: true), true, "loading: document 5, navigating, ready meanwhile",
			true),
		(Shown(5), true, "shown", false),
		(Shown(4, navigating: true), true, "shown, navigating", false),
		(Shown(6), false, "shown", false),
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
		ids.Committed(1, errorPage: false);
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
		foreach (var (state, _, _, _) in Table)
			AssertNext(state, new WindowEvent.SignInStarted(), new WindowState.SigningIn(), Clear);
		AssertNext(new WindowState.SigningIn(), new WindowEvent.NoPi(), new WindowState.WaitingForPi(), Nothing);
		AssertNext(new WindowState.WaitingForPi(), new WindowEvent.NoPi(), new WindowState.WaitingForPi(), Nothing);
		AssertNext(new WindowState.WaitingForPi(), new WindowEvent.SignedIn(Pi, Link, AlreadyMeasured: false), Measuring,
			Nothing);
		AssertNext(Measuring, new WindowEvent.Measured(), Loading(null, navigating: true), [new WindowEffect.Load(Link)]);
		AssertNext(new WindowState.SigningIn(), new WindowEvent.SignedIn(Pi, Link, AlreadyMeasured: true),
			Loading(null, navigating: true), [new WindowEffect.Load(Link)]);
		// A measurement anywhere else loads nothing.
		foreach (var (state, _, _, _) in Table.Where(row => row.State != Measuring))
			AssertNext(state, new WindowEvent.Measured(), state, Nothing);
	}

	[TestMethod]
	public void ACommitStartsACoveredDocumentNumberedByTheValuesSentToItAgain()
	{
		WindowState[] states =
		[
			Loading(null, navigating: true), Loading(3, navigating: true, readyMeanwhile: true), Shown(3),
			Shown(3, navigating: true),
		];
		foreach (var state in states) AssertNext(state, new WindowEvent.Committed(4), Loading(4), Clear);
		// The document of a sign-in given up, or an `about:` page before the sign-in answered: the window keeps signing
		// in.
		foreach (var state in BeforeADocument) AssertNext(state, new WindowEvent.Committed(4), state, Clear);
	}

	[TestMethod]
	public void AReplacedNavigationsCommitGivesNoNumberAndItsEndChangesNothing()
	{
		var commit = new WindowEvent.Committed(null);
		// The latest navigation is still under way: its end still counts; a ready kept is dropped.
		AssertNext(Loading(3, navigating: true, readyMeanwhile: true), commit, Loading(null, navigating: true), Clear);
		AssertNext(Shown(3, navigating: true), commit, Loading(null, navigating: true), Clear);
		AssertNext(Shown(3), commit, Loading(null), Clear);
		AssertNext(Loading(4), commit, Loading(null), Clear);
		AssertNext(Loading(null, navigating: true), commit, Loading(null, navigating: true), Clear);
		foreach (var state in BeforeADocument) AssertNext(state, commit, state, Clear);
		foreach (var (state, _, _, _) in Table) AssertNext(state, Replaced, state, Nothing);
	}

	[TestMethod]
	public void TheWindowLostItsPiWhenTheLatestNavigationLeftNoNumberedDocumentOrTheDocumentWasCutOff()
	{
		// A reload of a shown page whose Pi went away: the error page's commit, then the navigation's failed end.
		var state = Shown(3);
		foreach (var @event in new[] { Started, new WindowEvent.Committed(null), Ended })
			state = WindowStates.Next(state, @event).State;
		Assert.AreEqual(Loading(null), state);
		Assert.IsTrue(WindowStates.LostThePi(state, Ids(latestUnreachable: true, cutOff: false)));
		// The owner link's load failed with no commit.
		Assert.IsTrue(WindowStates.LostThePi(Loading(null), Ids(latestUnreachable: true, cutOff: false)));
		// A navigation that ends in a download, also with a status as if the Pi were gone, commits nothing: the document
		// stays, shown or covered.
		state = Loading(4);
		foreach (var @event in new[] { Started, Ended }) state = WindowStates.Next(state, @event).State;
		Assert.AreEqual(Loading(4), state);
		Assert.IsFalse(WindowStates.LostThePi(state, Ids(latestUnreachable: true, cutOff: false)));
		Assert.IsFalse(WindowStates.LostThePi(Shown(4), Ids(latestUnreachable: true, cutOff: false)));
		// A document cut off: its own navigation failed (Astra, Opus, Fable, review of the numbers, rounds 2 to 4); not
		// while a navigation is under way, whose end decides.
		Assert.IsTrue(WindowStates.LostThePi(Loading(4), Ids(latestUnreachable: true, cutOff: true)));
		Assert.IsTrue(WindowStates.LostThePi(Loading(4), Ids(latestUnreachable: false, cutOff: true)));
		Assert.IsFalse(WindowStates.LostThePi(Loading(4, navigating: true), Ids(latestUnreachable: false, cutOff: true)));
		Assert.IsFalse(
			WindowStates.LostThePi(Loading(null, navigating: true), Ids(latestUnreachable: true, cutOff: false)));
		// It said ready before: it is on screen and stays.
		Assert.IsFalse(WindowStates.LostThePi(Shown(4), Ids(latestUnreachable: false, cutOff: true)));
		// A failure that is no sign of a Pi gone (cancelled) leaves a document with no number covered, as before.
		Assert.IsFalse(WindowStates.LostThePi(Loading(null), Ids(latestUnreachable: false, cutOff: false)));
		foreach (var before in BeforeADocument)
			Assert.IsFalse(WindowStates.LostThePi(before, Ids(latestUnreachable: true, cutOff: true)), before.ToString());
	}

	[TestMethod]
	public void ADocumentAReplacedNavigationLeftIsNumberedWhenAskedAgainOnceNoNavigationIsUnderWay()
	{
		var asked = new WindowEvent.AskedAgain(7);
		AssertNext(Loading(null), asked, Loading(7), Nothing);
		// Anywhere else nothing changes: a navigation under way decides, a numbered document has its number.
		foreach (var (state, _, _, _) in Table.Where(row => row.State != Loading(null)))
			AssertNext(state, asked, state, Nothing);
		// Asked only with no navigation under way, no number, and a document a navigation of this sign-in committed.
		var askable = new NavigationIds();
		askable.Started(1);
		askable.Started(2);
		askable.Committed(1, errorPage: false);
		Assert.IsTrue(WindowStates.AsksAgain(Loading(null), askable));
		Assert.IsFalse(WindowStates.AsksAgain(Loading(null, navigating: true), askable));
		Assert.IsFalse(WindowStates.AsksAgain(Loading(4), askable));
		Assert.IsFalse(WindowStates.AsksAgain(Shown(4), askable));
		foreach (var before in BeforeADocument) Assert.IsFalse(WindowStates.AsksAgain(before, askable));
		Assert.IsFalse(WindowStates.AsksAgain(Loading(null), new NavigationIds()), "nothing committed");
	}

	[TestMethod]
	public void AReadyWithTheDocumentsNumberOrALaterOneShowsIt()
	{
		AssertNext(Loading(4), Ready(4), Shown(4), Nothing);
		AssertNext(Loading(4), Ready(9), Shown(4), Nothing, "later values of the same document");
		AssertNext(Loading(4), Ready(3), Loading(4), Nothing, "the document before's");
		AssertNext(Loading(4), Ready(0), Loading(4), Nothing, "the first values: the next document's, maybe");
		AssertNext(Loading(null), Ready(9), Loading(null), Nothing, "no document of the signed-in Pi");
		AssertNext(Loading(4, navigating: true), Ready(4), Loading(4, navigating: true, readyMeanwhile: true), Nothing);
		AssertNext(Shown(4), Ready(9), Shown(4), Nothing);
		AssertNext(Shown(4, navigating: true), Ready(5), Shown(4, navigating: true), Nothing);
		foreach (var state in BeforeADocument) AssertNext(state, Ready(9), state, Nothing);
	}

	[TestMethod]
	public void AHelloInAnotherVersionCoversAShownPageAndDropsAKeptReady()
	{
		var foreign = new WindowEvent.Hello(HostBridge.Version + 1);
		AssertNext(Shown(4), foreign, Loading(4), Clear);
		AssertNext(Shown(4, navigating: true), foreign, Loading(4, navigating: true), Clear);
		// A ready kept while a navigation away was under way is forgotten (Opus, Astra, Fable, review of the state
		// machine).
		AssertNext(Loading(4, navigating: true, readyMeanwhile: true), foreign, Loading(4, navigating: true), Clear);
		AssertNext(Loading(4), foreign, Loading(4), Clear);
		AssertNext(Loading(null), foreign, Loading(null), Clear);
		AssertNext(Loading(null, navigating: true), foreign, Loading(null, navigating: true), Clear);
		foreach (var state in BeforeADocument) AssertNext(state, foreign, state, Nothing);
		// The app's version: nothing changes (the page says hello once, as its bridge starts).
		foreach (var (state, _, _, _) in Table)
			AssertNext(state, new WindowEvent.Hello(HostBridge.Version), state, Nothing);
	}

	[TestMethod]
	public void ANavigationEndingWithoutACommitShowsWhatWasReadyAlsoWhenAnotherReplacedIt()
	{
		AssertNext(Loading(4), Started, Loading(4, navigating: true), Nothing);
		AssertNext(Shown(4), Started, Shown(4, navigating: true), Nothing);
		var kept = Loading(4, navigating: true, readyMeanwhile: true);
		AssertNext(kept, Ended, Shown(4), Nothing);
		AssertNext(kept, Replaced, kept, Nothing, "another navigation is under way");
		// A navigation replacing the one under way keeps it: the page answers a show once only (Astra, Fable,
		// review of the state machine: it stayed covered for good).
		AssertNext(kept, Started, kept, Nothing);
		AssertNext(Loading(4, navigating: true), Ended, Loading(4), Nothing);
		AssertNext(Loading(null, navigating: true), Ended, Loading(null), Nothing, "the owner link's load failed");
		AssertNext(Shown(4, navigating: true), Ended, Shown(4), Nothing);
		foreach (var state in BeforeADocument)
		{
			AssertNext(state, Started, state, Nothing);
			AssertNext(state, Ended, state, Nothing);
		}
	}

	[TestMethod]
	public void EachStateTakesTheControlsOfItsDocumentAndShowsItsDebugStringAndIndicator()
	{
		foreach (var (state, controls, line, loads) in Table)
		{
			Assert.AreEqual(controls, state.TakesControls(5), state.ToString());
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
		ids.Committed(2, errorPage: false);
		ids.Failed(1);
		Assert.IsFalse(ids.DocumentCutOff, "1 committed nothing");
		ids.Started(3);
		Assert.IsFalse(ids.LatestUnreachable, "3 is the latest now");
		ids.Failed(2);
		Assert.IsTrue(ids.DocumentCutOff, "2 committed it, 3 is the latest");
		Assert.IsFalse(ids.LatestUnreachable);
		ids.Committed(3, errorPage: false);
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
	public void OnlyADocumentANavigationOfThisSignInCommittedThatIsNoErrorPageCanBeAskedAgain()
	{
		var ids = new NavigationIds();
		ids.Started(1);
		ids.Committed(1, errorPage: false);
		Assert.IsTrue(ids.DocumentAskable, "under way when it committed");
		ids.Committed(1, errorPage: true);
		Assert.IsFalse(ids.DocumentAskable, "an error page never answers");
		ids.Ended(1);
		ids.Committed(1, errorPage: false);
		Assert.IsFalse(ids.DocumentAskable, "1 ended: a commit of it now is none of this sign-in's");
		ids.Forget();
		ids.Committed(2, errorPage: false);
		Assert.IsFalse(ids.DocumentAskable, "2 started before the sign-in");
	}

	[TestMethod]
	public void NoStateOrEventSaysTheOwnerLinkInItsText()
	{
		var link = new Uri("https://pi-stand-in.example/index.html?secret=owner");
		object[] carriers =
		[
			new WindowState.Measuring(Pi, link), new WindowEvent.SignedIn(Pi, link, AlreadyMeasured: true),
			new WindowEffect.Load(link), new PiConnection(Pi, link),
		];
		foreach (var carrier in carriers)
			Assert.IsFalse(carrier.ToString()!.Contains("secret", StringComparison.Ordinal), carrier.GetType().Name);
	}
}
