// The window's state machine (WindowState.cs), event by event as the macOS app's: a sign-in starts at "signing in" and
// forgets the page's controls; no Pi answering waits; signed in, it measures first or, measured already, loads the
// owner link; a page is covered until its document committed (by the latest navigation of this sign-in), said hello in
// the app's version and said it is ready, and again for each new document; a hello in another version covers it and its
// controls do not count; a ready while a navigation away is under way shows nothing until that navigation ends without
// a commit (then the document that stayed is shown), stays kept when another navigation starts, and is dropped when one
// commits or a hello in another version comes; a second hello in the app's version changes nothing; a replaced
// navigation's end changes nothing, its commit is not trusted; the debug strings are the macOS app's words; and which
// navigation counts (NavigationIds.cs): the latest of this sign-in, none of an earlier one.
using Pi.Core;

namespace Pi.Core.Tests;

[TestClass]
public sealed class WindowStateTests
{
	static readonly Uri Pi = new("https://pi-stand-in.example");
	static readonly Uri Link = new("https://pi-stand-in.example/index.html");

	/// <summary>The state after <paramref name="events"/> from signing in, and the effects of the last one.</summary>
	static (WindowState State, IReadOnlyList<WindowEffect> Effects) After(params WindowEvent[] events)
	{
		WindowState state = new WindowState.SigningIn();
		IReadOnlyList<WindowEffect> effects = [];
		foreach (var @event in events) (state, effects) = WindowStates.Next(state, @event);
		return (state, effects);
	}

	static readonly WindowEvent SignedIn = new WindowEvent.SignedIn(Pi, Link, AlreadyMeasured: true);
	static readonly WindowEvent Started = new WindowEvent.NavigationStarted();
	static readonly WindowEvent Trusted = new WindowEvent.Committed(Trusted: true);
	static readonly WindowEvent Ended = new WindowEvent.NavigationEnded(Replaced: false);
	static readonly WindowEvent Hello = new WindowEvent.Hello(HostBridge.Version);
	static readonly WindowEvent Ready = new WindowEvent.Ready();

	/// <summary>The owner link's document committed and greeted: what a page shows once it is ready.</summary>
	static readonly WindowEvent[] Greeted = [SignedIn, Started, Trusted, Ended, Hello];

	[TestMethod]
	public void ASignInStartsAtSigningInForgetsTheControlsAndWaitsWhileNoPiAnswers()
	{
		var (state, effects) = After(Greeted.Append(Ready).Append(new WindowEvent.SignInStarted()).ToArray());
		Assert.AreEqual(new WindowState.SigningIn(), state);
		CollectionAssert.AreEqual(new WindowEffect[] { new WindowEffect.ClearControls() }, effects.ToArray());
		Assert.AreEqual(new WindowState.WaitingForPi(), After(new WindowEvent.NoPi()).State);
		Assert.AreEqual(new WindowState.WaitingForPi(), After(new WindowEvent.NoPi(), new WindowEvent.NoPi()).State);
		// A commit before the sign-in answered (an `about:` page): nothing changes, the controls are forgotten.
		var (unchanged, forget) = After(new WindowEvent.Committed(Trusted: true));
		Assert.AreEqual(new WindowState.SigningIn(), unchanged);
		CollectionAssert.AreEqual(new WindowEffect[] { new WindowEffect.ClearControls() }, forget.ToArray());
	}

	[TestMethod]
	public void SignedInItMeasuresFirstOrLoadsTheOwnerLinkAtOnce()
	{
		var (measuring, none) = After(new WindowEvent.SignedIn(Pi, Link, AlreadyMeasured: false));
		Assert.AreEqual(new WindowState.Measuring(Pi, Link), measuring);
		Assert.AreEqual(0, none.Count);
		var expected = new WindowState.Loading(Pi, Document.NotCommitted, new NavigationState.UnderWay(false));
		var (loading, load) =
			After(new WindowEvent.SignedIn(Pi, Link, AlreadyMeasured: false), new WindowEvent.Measured());
		Assert.AreEqual(expected, loading);
		CollectionAssert.AreEqual(new WindowEffect[] { new WindowEffect.Load(Link) }, load.ToArray());
		var (atOnce, loadAtOnce) = After(SignedIn);
		Assert.AreEqual(expected, atOnce);
		CollectionAssert.AreEqual(new WindowEffect[] { new WindowEffect.Load(Link) }, loadAtOnce.ToArray());
		// Measured again, or measured with no sign-in: nothing loads.
		Assert.AreEqual(0, After(SignedIn, new WindowEvent.Measured()).Effects.Count);
		Assert.AreEqual(new WindowState.SigningIn(), After(new WindowEvent.Measured()).State);
	}

	[TestMethod]
	public void ThePageIsCoveredUntilItsDocumentSaidHelloAndReadyAndAgainAfterAReload()
	{
		Assert.IsInstanceOfType<WindowState.Loading>(After(SignedIn, Hello, Ready).State, "nothing before a commit");
		Assert.IsInstanceOfType<WindowState.Loading>(
			After(SignedIn, Started, Trusted, Ended, Ready).State, "nothing before a hello");
		Assert.AreEqual(new WindowState.Shown(Pi, false), After(Greeted.Append(Ready).ToArray()).State);
		// A second hello in the app's version, as p3's page says it again right before ready: nothing changes.
		Assert.AreEqual(After(Greeted).State, After(Greeted.Append(Hello).ToArray()).State);
		Assert.AreEqual(0, After(Greeted.Append(Hello).ToArray()).Effects.Count);
		Assert.AreEqual(new WindowState.Shown(Pi, false), After(Greeted.Concat([Hello, Ready, Hello]).ToArray()).State);
		// A hello before the commit is forgotten; the one again right before ready greets (Fable, review of the second
		// hello).
		Assert.AreEqual(
			new WindowState.Shown(Pi, false), After(SignedIn, Started, Hello, Trusted, Ended, Hello, Ready).State);
		Assert.AreEqual(0, After(Greeted.Concat([Hello, Ready, Hello]).ToArray()).Effects.Count);
		// A reload: covered again, its hello counts anew, and its controls are forgotten at the commit.
		var (reloaded, effects) = After(Greeted.Append(Ready).Append(Started).Append(Trusted).ToArray());
		Assert.AreEqual(new WindowState.Loading(Pi, Document.Committed, new NavigationState.None()), reloaded);
		CollectionAssert.AreEqual(new WindowEffect[] { new WindowEffect.ClearControls() }, effects.ToArray());
		Assert.IsInstanceOfType<WindowState.Loading>(
			After(Greeted.Concat([Ready, Started, Trusted, Ready]).ToArray()).State);
		Assert.AreEqual(
			new WindowState.Shown(Pi, false),
			After(Greeted.Concat([Ready, Started, Trusted, Hello, Ready]).ToArray()).State);
	}

	[TestMethod]
	public void AHelloInAnotherVersionCoversThePageAndItsControlsDoNotCount()
	{
		var (state, effects) = After(Greeted.Concat([Ready, new WindowEvent.Hello(HostBridge.Version + 1)]).ToArray());
		Assert.AreEqual(new WindowState.Loading(Pi, Document.Committed, new NavigationState.None()), state);
		Assert.IsFalse(state.TakesControls);
		CollectionAssert.AreEqual(new WindowEffect[] { new WindowEffect.ClearControls() }, effects.ToArray());
		Assert.IsInstanceOfType<WindowState.Loading>(
			After(Greeted.Concat([Ready, new WindowEvent.Hello(2), Ready]).ToArray()).State);
		// A ready kept while a navigation away was under way is forgotten (Opus, Astra, Fable, review of the state
		// machine).
		var (forgotten, cleared) =
			After(Greeted.Concat([Started, Ready, new WindowEvent.Hello(HostBridge.Version + 1)]).ToArray());
		Assert.AreEqual(new WindowState.Loading(Pi, Document.Committed, new NavigationState.UnderWay(false)), forgotten);
		CollectionAssert.AreEqual(new WindowEffect[] { new WindowEffect.ClearControls() }, cleared.ToArray());
		Assert.IsInstanceOfType<WindowState.Loading>(
			After(Greeted.Concat([Started, Ready, new WindowEvent.Hello(2), Ended]).ToArray()).State);
		Assert.IsTrue(After(Greeted).State.TakesControls, "greeted, loading");
		Assert.IsTrue(After(Greeted.Append(Ready).ToArray()).State.TakesControls, "shown");
	}

	[TestMethod]
	public void AReadyWhileANavigationAwayIsUnderWayIsDroppedWhenItCommits()
	{
		var (meanwhile, _) = After(Greeted.Concat([Started, Ready]).ToArray());
		Assert.AreEqual(new WindowState.Loading(Pi, Document.Greeted, new NavigationState.UnderWay(true)), meanwhile);
		Assert.AreEqual(new WindowState.Loading(Pi, Document.Committed, new NavigationState.None()),
			After(Greeted.Concat([Started, Ready, Trusted]).ToArray()).State);
	}

	[TestMethod]
	public void ANavigationThatEndsWithoutACommitShowsTheDocumentThatStayedIfItWasReady()
	{
		Assert.AreEqual(new WindowState.Shown(Pi, false), After(Greeted.Concat([Started, Ready, Ended]).ToArray()).State);
		Assert.AreEqual(new WindowState.Loading(Pi, Document.Greeted, new NavigationState.None()),
			After(Greeted.Concat([Started, Ended]).ToArray()).State);
		// Shown, a navigation away that ends: still shown.
		Assert.AreEqual(new WindowState.Shown(Pi, true), After(Greeted.Concat([Ready, Started]).ToArray()).State);
		Assert.AreEqual(new WindowState.Shown(Pi, false), After(Greeted.Concat([Ready, Started, Ended]).ToArray()).State);
	}

	[TestMethod]
	public void AReadyKeptStaysKeptWhenAnotherNavigationStarts()
	{
		// Start A, ready, start B (A replaced), A ends, B ends without a commit: the document that said ready is shown
		// (Astra, Fable, review of the state machine: it stayed covered for good).
		var replaced = new WindowEvent.NavigationEnded(Replaced: true);
		Assert.AreEqual(
			new WindowState.Shown(Pi, false),
			After(Greeted.Concat([Started, Ready, Started, replaced, Ended]).ToArray()).State);
	}

	[TestMethod]
	public void AReplacedNavigationsEndChangesNothingAndAnUntrustedCommitIsNotCommitted()
	{
		var under = After(Greeted.Concat([Started, Ready]).ToArray()).State;
		Assert.AreEqual(under, WindowStates.Next(under, new WindowEvent.NavigationEnded(Replaced: true)).State);
		// The latest navigation is still under way: its wait goes on, the ready kept is dropped.
		Assert.AreEqual(new WindowState.Loading(Pi, Document.NotCommitted, new NavigationState.UnderWay(false)),
			After(Greeted.Concat([Started, Ready, new WindowEvent.Committed(Trusted: false)]).ToArray()).State);
		Assert.AreEqual(new WindowState.Loading(Pi, Document.NotCommitted, new NavigationState.None()),
			After(Greeted.Concat([Ready, new WindowEvent.Committed(Trusted: false)]).ToArray()).State);
		Assert.IsInstanceOfType<WindowState.Loading>(
			After(SignedIn, Started, new WindowEvent.Committed(Trusted: false), Hello, Ready).State);
	}

	[TestMethod]
	public void TheDebugStringsAreTheMacOSAppsWords()
	{
		Assert.AreEqual("signing in", new WindowState.SigningIn().Describe());
		Assert.AreEqual("waiting for Pi", new WindowState.WaitingForPi().Describe());
		Assert.AreEqual("measuring the window", new WindowState.Measuring(Pi, Link).Describe());
		Assert.AreEqual("loading: not committed, navigating", After(SignedIn).State.Describe());
		Assert.AreEqual("loading: committed", After(SignedIn, Started, Trusted).State.Describe());
		Assert.AreEqual(
			"loading: greeted, navigating, ready meanwhile",
			After(Greeted.Concat([Started, Ready]).ToArray()).State.Describe());
		Assert.AreEqual("shown", new WindowState.Shown(Pi, false).Describe());
		Assert.AreEqual("shown, navigating", new WindowState.Shown(Pi, true).Describe());
		Assert.IsTrue(
			new WindowState.SigningIn().Loads && After(SignedIn).State.Loads && new WindowState.Measuring(Pi, Link).Loads);
		Assert.IsFalse(new WindowState.WaitingForPi().Loads);
	}

	[TestMethod]
	public void OnlyTheLatestNavigationOfThisSignInCounts()
	{
		var ids = new NavigationIds();
		ids.Started(1);
		ids.Started(2);
		Assert.IsFalse(ids.IsLatest(1), "replaced by 2");
		Assert.IsTrue(ids.IsLatest(2));
		// A sign-in later (the page's process ended): navigation 2 is an earlier sign-in's.
		ids.Forget();
		Assert.IsFalse(ids.IsLatest(2));
	}
}
