// The window's table (WindowState.cs), row by row as ERNDL-1474's "The window's states (macOS and Windows apps)" and
// ERNDL-1185's "Recovery" write them; the shared traces of both apps run in ConformanceTests, the events in the order
// WebView2 raises them through the production glue in PageModelTests. Signing in: a sign-in starts from measuring,
// loading, shown, signed out and the fallback, learning the page's route, and changes nothing while one is under way;
// the channel's answer opens the sign-in's document, no Pi waits; the document's commit and the end of its navigation
// once none may still commit check the sign-in kept, and without a document of the Pi, or a refused load, the Pi is
// unreachable; a valid sign-in, or one redeemed, loads the route once measured (the root when there is none, never one
// under /_p4/ or /_pi-roam/), else measures first; none kept, or refused, redeems an owner link, a refused link once
// more, then the fallback; a failed step is unreachable. Unreachable: waited for and signed in again once, then the
// fallback, with Show anyway only over a page of the Pi. Measuring: measured loads the route, and says the hello a
// document of the Pi committing or saying hello meanwhile is owed, which a bye or a hello in another version drops.
// Signed out: nothing but a sign-in moves it (a crash neither), a new web view aside; a page says it from a document of
// the Pi there. The page: a commit covers the new document and has the app say hello, and ends the wait once no
// navigation may still commit; an end that is not settled leaves one under way; the hello's number is what a ready must
// reach, and the pointer is given again; a ready with that number or a later one shows the document of the Pi there; a
// ready during a navigation away is kept and shows the document once none may still commit; a page hello covers and
// asks again, a hello in another version and a bye cover and ask nothing; a refused load of the route leaves no
// navigation under way; the document cut off; the window lost its Pi once no navigation may still commit, when the
// latest navigation failed as if the Pi were gone (or was refused) and left no document of the Pi, or the document was
// cut off before it was shown. Recovery: a crash reloads in place once, WebView2's browser gone makes a new web view
// once (a sign-in's start again, the route's load, or nothing more where nothing is loaded), then the fallback; a page
// shown gives the recovery back. Show anyway shows the page without the bridge until its next hello or a commit; the
// 8 s mark a covered page slow, kept across its documents. Each state's debug string, indicator, trouble and Show
// anyway; and what is known of the navigations (NavigationIds.cs).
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
	static readonly WindowEffect[] LoadRoot = [new WindowEffect.Load(Pi, "/")];

	/// <summary>A loading state: a document of the Pi there unless not <paramref name="document"/>.</summary>
	static WindowState.Loading Loading(
		long? asked, bool navigating = false, bool readyMeanwhile = false, bool document = true, bool cutOff = false) =>
		new(Pi, document, navigating ? new NavigationState.UnderWay(readyMeanwhile) : new NavigationState.None())
		{
			CutOff = cutOff,
			Asked = asked,
		};

	/// <summary>A shown state, having answered the hello numbered <paramref name="asked"/>.</summary>
	static WindowState.Shown Shown(long asked = 5, bool navigating = false) =>
		new(Pi, asked) { Navigating = navigating };

	/// <summary>The fallback over the Pi for <paramref name="reason"/>, a document of the Pi there if so.</summary>
	static WindowState.Fallback Fallback(FallbackReason reason, bool document = false) => new(Pi, reason, document);

	/// <summary>The root's load: nothing committed yet, its navigation under way.</summary>
	static readonly WindowState.Loading Loads = Loading(null, navigating: true, document: false);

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
		(Loading(3) with { Slow = true }, "loading: document, asked 3, slow", true),
		(Shown(), "shown", false),
		(Shown(navigating: true), "shown, navigating", false),
		(Fallback(FallbackReason.Crashed), "fallback: crashed", false),
		(Fallback(FallbackReason.Unreachable, document: true), "fallback: unreachable", false),
		(Fallback(FallbackReason.SignInRefused), "fallback: signInRefused", false),
		(Fallback(FallbackReason.NotReady, document: true), "fallback: notReady", false),
	];

	/// <summary>
	/// Asserts the state after <paramref name="event"/> in <paramref name="state"/> (not <paramref name="recovered"/>,
	/// unless so), its effects and its <c>Recovered</c> (as before, unless <paramref name="recovers"/> says).
	/// </summary>
	static void AssertNext(
		WindowState state, WindowEvent @event, WindowState expected, WindowEffect[] effects, string? why = null,
		bool recovered = false, bool? recovers = null)
	{
		var (next, done) = new WindowMachine(state, recovered, null).Take(@event);
		Assert.AreEqual(expected, next.State, why ?? $"{state} after {@event}");
		CollectionAssert.AreEqual(effects, done.ToArray(), why ?? $"{state} after {@event}");
		Assert.AreEqual(recovers ?? (recovered && next.State is not WindowState.Shown), next.Recovered,
			why ?? $"{state} after {@event}: recovered");
	}

	/// <summary>The state after each of <paramref name="events"/> from <paramref name="state"/>.</summary>
	static WindowState After(WindowState state, params WindowEvent[] events)
	{
		var machine = new WindowMachine(state, false, null);
		foreach (var @event in events) (machine, _) = machine.Take(@event);
		return machine.State;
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
	public void ASignInStartsFromAPageSignedOutOrTheFallbackAndChangesNothingWhileOneIsUnderWay()
	{
		WindowState[] from = [SignedOut, Measuring, Owed, .. Table.Select(row => row.State).Where(state =>
			state is WindowState.Loading or WindowState.Shown or WindowState.Fallback)];
		WindowEffect[] signIn = [new WindowEffect.GiveAgain(), new WindowEffect.Ask()];
		foreach (var state in from)
		{
			// The person's Reload and Sign in give the recovery back.
			AssertNext(state, new WindowEvent.SignInStarted("/w/pi"), Connecting, signIn, recovered: true,
				recovers: false);
			var (next, _) = new WindowMachine(state, false, "/w/old").Take(new WindowEvent.SignInStarted("/w/pi"));
			Assert.AreEqual("/w/pi", next.Route, "the page's route learned");
			(next, _) = new WindowMachine(state, false, "/w/old").Take(new WindowEvent.SignInStarted(null));
			Assert.AreEqual("/w/old", next.Route, "none kept the last known");
			(next, _) = new WindowMachine(state, false, "/w/old").Take(new WindowEvent.SignInStarted("/_p4/signed-in"));
			Assert.AreEqual("/w/old", next.Route, "never one under /_p4/");
			(next, _) = new WindowMachine(state, false, "/w/old")
				.Take(new WindowEvent.SignInStarted("/_pi-roam/signed-in"));
			Assert.AreEqual("/w/old", next.Route, "never one under /_pi-roam/");
		}
		// One sign-in at a time.
		foreach (var state in SigningIn) AssertNext(state, new WindowEvent.SignInStarted("/w/pi"), state, Nothing);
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
	public void TheSignInsDocumentIsCheckedOnceNoNavigationMayStillCommitAndWithoutOneThePiIsUnreachable()
	{
		var opening = new WindowState.Opening(Pi, false);
		var opened = new WindowState.Opening(Pi, true);
		AssertNext(opening, DocumentUnsettled, opened, Nothing);
		AssertNext(opened, ErrorPage, opening, Nothing, "the latest commit decides");
		AssertNext(opened, EndedUnsettled, opened, Nothing, "another navigation may still commit");
		AssertNext(opened, Ended, new WindowState.Checking(Pi), [new WindowEffect.Check(Pi)]);
		// The Pi unreachable: waited for once, then the fallback, with no Show anyway over the app's own step.
		foreach (var unreachable in new WindowEvent[] { Ended, new WindowEvent.LoadRefused() })
		{
			AssertNext(opening, unreachable, WaitingForPi, Wait, "an error page, nothing committed, or refused",
				recovers: true);
			AssertNext(opening, unreachable, Fallback(FallbackReason.Unreachable), Nothing, recovered: true);
		}
		// The page's own events, a measurement and a failure change nothing while it opens: a failure reaches a sign-in
		// as its effect's.
		WindowEvent[] others =
		[
			Started, new WindowEvent.Hello(), new WindowEvent.Bye(), new WindowEvent.ForeignHello(), Ready(9),
			new WindowEvent.Said(3), new WindowEvent.Measured(), new WindowEvent.CutOff(), new WindowEvent.SignedOut(9),
			new WindowEvent.Crashed(), new WindowEvent.Lost("/w/pi"), new WindowEvent.ScriptFailed(),
			new WindowEvent.Delivered(), new WindowEvent.Slow(), new WindowEvent.ShowAnyway(),
		];
		foreach (var @event in others) AssertNext(opened, @event, opened, Nothing);
	}

	[TestMethod]
	public void AValidSignInLoadsTheRouteOnceMeasuredAndNoneOrARefusedOneRedeemsAnOwnerLink()
	{
		var checking = new WindowState.Checking(Pi);
		AssertNext(checking, Checked(SignInCheck.Valid), Loads, LoadRoot);
		AssertNext(checking, Checked(SignInCheck.Valid, measured: false), Measuring, Nothing);
		AssertNext(checking, Checked(SignInCheck.None), new WindowState.Redeeming(Pi, false), Redeem);
		AssertNext(checking, Checked(SignInCheck.Refused), new WindowState.Redeeming(Pi, false), Redeem);
		AssertNext(checking, Checked(SignInCheck.Failed), WaitingForPi, Wait, recovers: true);
		AssertNext(checking, Checked(SignInCheck.Failed), Fallback(FallbackReason.Unreachable), Nothing,
			recovered: true);
		AssertNext(checking, DocumentSettled, checking, Nothing, "a commit while signing in counts for nothing");
		AssertNext(checking, Redeemed(Redemption.Kept), checking, Nothing);
	}

	[TestMethod]
	public void ARedeemedLinkSignsInARefusedOneIsTriedOnceMoreThenTheFallbackAndAFailureIsUnreachable()
	{
		var first = new WindowState.Redeeming(Pi, false);
		var second = new WindowState.Redeeming(Pi, true);
		foreach (var redeeming in new[] { first, second })
		{
			AssertNext(redeeming, Redeemed(Redemption.Kept), Loads, LoadRoot);
			AssertNext(redeeming, Redeemed(Redemption.Kept, measured: false), Measuring, Nothing);
			AssertNext(redeeming, Redeemed(Redemption.Failed), WaitingForPi, Wait, recovers: true);
			AssertNext(redeeming, Redeemed(Redemption.Failed), Fallback(FallbackReason.Unreachable), Nothing,
				recovered: true);
			AssertNext(redeeming, Checked(SignInCheck.Valid), redeeming, Nothing);
		}
		AssertNext(first, Redeemed(Redemption.Refused), second, Redeem);
		AssertNext(second, Redeemed(Redemption.Refused), Fallback(FallbackReason.SignInRefused), Nothing);
	}

	[TestMethod]
	public void MeasuredLoadsTheRouteAndSaysTheHelloADocumentOfThePiIsOwed()
	{
		AssertNext(Measuring, new WindowEvent.Measured(), Loads, LoadRoot);
		AssertNext(Owed, new WindowEvent.Measured(), Loads, [new WindowEffect.Load(Pi, "/"), new WindowEffect.Hello()]);
		// The window's last known route, once signed in (the owner's amendment).
		var (next, effects) = new WindowMachine(Measuring, false, "/w/pi?tab=2#end").Take(new WindowEvent.Measured());
		Assert.AreEqual(Loads, next.State);
		CollectionAssert.AreEqual(new[] { new WindowEffect.Load(Pi, "/w/pi?tab=2#end") }, effects.ToArray());
		Assert.IsNull(WindowMachine.Opened("/_p4/sign-in/owner/").Route, "never one under /_p4/");
		Assert.IsNull(WindowMachine.Opened("/_pi-roam/sign-in/owner/").Route, "never one under /_pi-roam/");
		AssertNext(Measuring, DocumentSettled, Owed, Nothing);
		AssertNext(Measuring, DocumentUnsettled, Owed, Nothing);
		AssertNext(Measuring, new WindowEvent.Hello(), Owed, Nothing);
		AssertNext(Measuring, ErrorPage, Measuring, Nothing, "no document of the Pi: owed nothing");
		AssertNext(Owed, new WindowEvent.Bye(), Measuring, Nothing);
		AssertNext(Owed, new WindowEvent.ForeignHello(), Measuring, Nothing);
		AssertNext(Owed, Ready(9), Owed, Nothing);
		AssertNext(Owed, new WindowEvent.SignedOut(9), Owed, Nothing);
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
			new WindowEvent.Bye(), Ready(9), new WindowEvent.Said(3), new WindowEvent.SignedOut(9),
			// A crash signs nothing in: the person's Sign in does (ERNDL-1185).
			new WindowEvent.Crashed(), new WindowEvent.Lost("/w/pi"), new WindowEvent.ScriptFailed(),
			new WindowEvent.Delivered(), new WindowEvent.Slow(), new WindowEvent.ShowAnyway(),
		];
		foreach (var @event in events) AssertNext(SignedOut, @event, SignedOut, Nothing);
		// The browser's end only notes the web view gone: the person's Sign in makes the new one.
		AssertNext(SignedOut, new WindowEvent.BrowserGone("/w/pi"), SignedOut, Nothing);
	}

	[TestMethod]
	public void APageThatSaysSignedOutFromADocumentOfThePiThereIsSignedOut()
	{
		var signedOut = new WindowEvent.SignedOut(9);
		WindowState[] there = [Loading(4), Loading(2, cutOff: true), Shown()];
		foreach (var state in there) AssertNext(state, signedOut, SignedOut, Nothing);
		// During a navigation away it waits for its end, as a ready meanwhile does: an end without a commit applies it,
		// a commit drops it (the next document speaks for itself; the macOS session, against round 11's dropping).
		WindowState[] navigating = [Loading(3, navigating: true, readyMeanwhile: true), Shown(navigating: true)];
		foreach (var state in navigating)
		{
			var kept = After(state, signedOut);
			Assert.IsTrue(kept is WindowState.Loading { SignedOutMeanwhile: true } or WindowState.Shown
			{
				SignedOutMeanwhile: true,
			}, $"{state}");
			Assert.AreEqual(kept, After(kept, new WindowEvent.NavigationEnded(Settled: false)), "not settled: kept");
			AssertNext(kept, Ended, SignedOut, Nothing);
			AssertNext(kept, DocumentSettled, Loading(null), Hello);
		}
		// It stays with its document: covered again by the page's hello, a bye or one in another version, and shown
		// anyway (Opus, the follow-up's review: this app's own rows, no shared trace has them).
		var shownKept = After(Shown(navigating: true), signedOut);
		foreach (var cover in new WindowEvent[]
		{
			new WindowEvent.Hello(), new WindowEvent.Bye(), new WindowEvent.ForeignHello(),
		})
		{
			var covered = After(shownKept, cover);
			Assert.IsTrue(covered is WindowState.Loading { SignedOutMeanwhile: true }, $"{cover}");
			Assert.AreEqual(SignedOut, After(covered, Ended), $"{cover}");
		}
		var slowKept = After(Loading(3, navigating: true) with { Slow = true }, signedOut);
		var shownAnyway = After(slowKept, new WindowEvent.ShowAnyway());
		Assert.IsTrue(shownAnyway is WindowState.Shown { Asked: null, SignedOutMeanwhile: true });
		Assert.AreEqual(SignedOut, After(shownAnyway, Ended));
		// No document of the Pi there (nothing committed since the load, an error page): one the window no longer loads.
		foreach (var state in new[] { Loads, Loading(4, document: false) }) AssertNext(state, signedOut, state, Nothing);
		// While signing in, measuring or signed out already: nothing.
		foreach (var state in BeforeADocument) AssertNext(state, signedOut, state, Nothing);
	}

	[TestMethod]
	public void ASignedOutCountsByTheNumberOfTheLatestHelloSaidToTheDocumentThere()
	{
		// At or above the latest hello, also after its ready; below it, or with none said since the page left, nothing.
		AssertNext(Loading(4), new WindowEvent.SignedOut(4), SignedOut, Nothing);
		AssertNext(Loading(4), new WindowEvent.SignedOut(5), SignedOut, Nothing);
		AssertNext(Loading(4), new WindowEvent.SignedOut(3), Loading(4), Nothing);
		AssertNext(Shown(5), new WindowEvent.SignedOut(5), SignedOut, Nothing);
		AssertNext(Shown(5), new WindowEvent.SignedOut(4), Shown(5), Nothing);
		AssertNext(Loading(null), new WindowEvent.SignedOut(9), Loading(null), Nothing);
		// The latest hello said: set by a hello to the page (a retry's under the fallback too), kept through its ready
		// and Show anyway, cleared when the page leaves (a bye, one in another version, a commit, a crash, the browser's
		// end) or the window signs in.
		var machine = new WindowMachine(Loading(null), false, null);
		Assert.IsNull(machine.LatestHello);
		(machine, _) = machine.Take(new WindowEvent.Said(6));
		Assert.AreEqual(6, machine.LatestHello);
		(machine, _) = machine.Take(Ready(6));
		Assert.IsTrue(machine.State is WindowState.Shown);
		Assert.AreEqual(6, machine.LatestHello, "kept through its ready");
		foreach (var leaves in new WindowEvent[]
		{
			new WindowEvent.Bye(), new WindowEvent.ForeignHello(), DocumentSettled, new WindowEvent.Crashed(),
			new WindowEvent.BrowserGone("/w/pi"), new WindowEvent.SignInStarted(null),
		})
		{
			var (left, _) = machine.Take(leaves);
			Assert.IsNull(left.LatestHello, $"{leaves}");
		}
		var fallback = new WindowMachine(Fallback(FallbackReason.NotReady, document: true), false, null);
		Assert.IsNull(fallback.LatestHello);
		(fallback, _) = fallback.Take(new WindowEvent.Said(7));
		Assert.AreEqual(7, fallback.LatestHello, "a retry's hello under the fallback");
		(fallback, _) = fallback.Take(new WindowEvent.ShowAnyway());
		Assert.IsTrue(fallback.State is WindowState.Shown { Asked: null });
		Assert.AreEqual(7, fallback.LatestHello, "kept over the page shown anyway");
		Assert.IsTrue(fallback.Take(new WindowEvent.SignedOut(7)).Next.State is WindowState.SignedOut);
		Assert.IsNull(new WindowMachine(SignedOut, false, null).LatestHello);
		// Kept under the fallback, where a signedOut changes nothing, and counted over the page shown anyway: a shown
		// page, recovered once, loses the Pi with its document there.
		var lost = new WindowMachine(Shown(5), true, null).Take(new WindowEvent.Lost("/w/pi")).Next;
		Assert.IsTrue(lost.State is WindowState.Fallback { Document: true }, $"{lost.State}");
		Assert.AreEqual(5, lost.LatestHello);
		var (under, _) = lost.Take(new WindowEvent.SignedOut(5));
		Assert.AreEqual(lost.State, under.State, "a signedOut under the fallback");
		Assert.AreEqual(5, under.LatestHello);
		(under, _) = under.Take(new WindowEvent.ShowAnyway());
		Assert.IsTrue(under.Take(new WindowEvent.SignedOut(5)).Next.State is WindowState.SignedOut);
	}

	[TestMethod]
	public void ARefusedLoadOfTheRouteLeavesNoNavigationUnderWay()
	{
		// Astra, review of the migration, round 8: the root's navigation, never started, was waited for.
		var refused = new WindowEvent.LoadRefused();
		AssertNext(Loads, refused, Loading(null, document: false), Nothing);
		AssertNext(Shown(), refused, Shown(), Nothing);
		AssertNext(Loading(3, navigating: true), refused, Loading(3), Nothing);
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
	public void ACommitOrAnEndWhileAnotherNavigationMayStillCommitLeavesOneUnderWay()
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
		// An end while another navigation may still commit (one whose start went unseen): one is under way.
		foreach (var (state, _, _) in Table)
		{
			var underWay = state switch
			{
				WindowState.Loading { Navigation: NavigationState.None } loading => loading with
				{
					Navigation = new NavigationState.UnderWay(false),
				},
				WindowState.Shown shown => shown with { Navigating = true },
				WindowState.Fallback fallback => fallback with { Navigating = true },
				_ => state,
			};
			AssertNext(state, EndedUnsettled, underWay, Nothing);
		}
	}

	[TestMethod]
	public void ADocumentOfThePiIsOneCommittedSinceTheLoadWhicheverNavigationCommittedIt()
	{
		// The root loads: nothing of the Pi there yet.
		var state = After(Measuring, new WindowEvent.Measured());
		Assert.IsFalse(((WindowState.Loading)state).Document);
		// Astra, review of the migration, round 2: one an earlier navigation commits since is the Pi's too.
		state = After(state, DocumentUnsettled);
		Assert.IsTrue(((WindowState.Loading)state).Document);
		state = After(state, ErrorPage);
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
		AssertNext(Shown(), said, Shown(7), Again, "asked again after a failed script: still shown");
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
		WindowState state = After(Shown(), Started, ErrorPage, Ended);
		Assert.AreEqual(Loading(null, document: false), state);
		var unreachable = Ids(latestUnreachable: true);
		Assert.IsTrue(WindowMachine.LostThePi(state, unreachable));
		// The error page asked (WebView2's never answers); the root's load failed with no commit.
		Assert.IsTrue(WindowMachine.LostThePi(Loading(5, document: false), unreachable));
		var nothingCommitted = new NavigationIds();
		nothingCommitted.Started(1);
		nothingCommitted.Failed(1);
		nothingCommitted.Ended(1);
		Assert.IsTrue(WindowMachine.LostThePi(Loading(null, document: false), nothingCommitted));
		// A replaced navigation not ended yet may still commit a document of the Pi: nothing signs in before it ended
		// (Astra, review of the migration, round 9).
		var replacedPending = new NavigationIds();
		replacedPending.Started(1);
		replacedPending.Started(2);
		replacedPending.Failed(2);
		replacedPending.Ended(2);
		Assert.IsFalse(WindowMachine.LostThePi(Loading(null, document: false), replacedPending));
		replacedPending.Ended(1);
		Assert.IsTrue(WindowMachine.LostThePi(Loading(null, document: false), replacedPending));
		// Another navigation's document of the Pi is there: asked and shown on its ready, not given up for a sign-in
		// (Astra, review of the migration, round 3).
		Assert.IsFalse(WindowMachine.LostThePi(Loading(5), unreachable));
		Assert.IsFalse(WindowMachine.LostThePi(Loading(null), unreachable));
		// A navigation that ends in a download, also with a status as if the Pi were gone, commits nothing: the document
		// stays, shown or covered.
		state = Loading(4);
		state = After(state, Started, Ended);
		Assert.AreEqual(Loading(4), state);
		Assert.IsFalse(WindowMachine.LostThePi(state, unreachable));
		Assert.IsFalse(WindowMachine.LostThePi(Shown(), unreachable));
		// A document cut off: its own navigation failed (Astra, Opus, Fable, review of the numbers, rounds 2 to 4); not
		// while a navigation is under way, whose end decides.
		var settled = Ids(latestUnreachable: false);
		Assert.IsTrue(WindowMachine.LostThePi(Loading(4, cutOff: true), unreachable));
		Assert.IsTrue(WindowMachine.LostThePi(Loading(4, cutOff: true), settled));
		Assert.IsFalse(WindowMachine.LostThePi(Loading(4, navigating: true, cutOff: true), settled));
		Assert.IsFalse(WindowMachine.LostThePi(Loads, unreachable));
		// A failure that is no sign of a Pi gone (cancelled) leaves no document of the Pi covered, as before.
		Assert.IsFalse(WindowMachine.LostThePi(Loading(null, document: false), settled));
		foreach (var before in BeforeADocument)
			Assert.IsFalse(WindowMachine.LostThePi(before, unreachable), before.ToString());
	}

	[TestMethod]
	public void ACrashReloadsThePageInPlaceOnceThenTheFallback()
	{
		var crashed = new WindowEvent.Crashed();
		WindowEffect[] reload = [new WindowEffect.GiveAgain(), new WindowEffect.Reload(Pi, "/")];
		foreach (var state in new WindowState[] { Shown(), Loading(3), Loading(4, navigating: true), Loads })
		{
			// Never a sign-in (ERNDL-1185, rule 3).
			AssertNext(state, crashed, Loads, reload, recovers: true);
			// From the page, the fallback keeps its navigation under way.
			bool navigating = state is WindowState.Loading { Navigation: NavigationState.UnderWay };
			AssertNext(state, crashed, Fallback(FallbackReason.Crashed) with { Navigating = navigating }, Again,
				recovered: true);
		}
		var (next, effects) = new WindowMachine(Shown(), false, "/w/pi").Take(crashed);
		CollectionAssert.AreEqual(
			new WindowEffect[] { new WindowEffect.GiveAgain(), new WindowEffect.Reload(Pi, "/w/pi") }, effects.ToArray());
		// From the page, the fallback keeps its navigation and its retry, for Show anyway.
		AssertNext(Loading(4, navigating: true) with { Retry = Retry.Owed }, crashed,
			Fallback(FallbackReason.Crashed) with { Navigating = true, Retry = Retry.Owed }, Again, recovered: true);
		// The fallback's document is gone; anything else waits for its own failure or the person.
		AssertNext(Fallback(FallbackReason.Unreachable, document: true), crashed, Fallback(FallbackReason.Unreachable),
			Nothing);
		foreach (var state in BeforeADocument) AssertNext(state, crashed, state, Nothing);
	}

	[TestMethod]
	public void TheBrowserGoneMakesANewWebViewOnceThenTheFallback()
	{
		var gone = new WindowEvent.BrowserGone("/w/pi/s/1");
		var recreate = new WindowEffect.Recreate();
		foreach (var state in new WindowState[] { Shown(), Loading(3), Loads })
		{
			var (next, effects) = new WindowMachine(state, false, null).Take(gone);
			Assert.AreEqual(Loads, next.State);
			Assert.IsTrue(next.Recovered);
			Assert.AreEqual("/w/pi/s/1", next.Route, "the page's route learned");
			CollectionAssert.AreEqual(
				new WindowEffect[] { new WindowEffect.GiveAgain(), recreate, new WindowEffect.Load(Pi, "/w/pi/s/1") },
				effects.ToArray());
			AssertNext(state, gone, Fallback(FallbackReason.Crashed) with { Navigating = state == Loads },
				[new WindowEffect.GiveAgain()], recovered: true);
		}
		// The page's route is learned wherever a page may be there, never while measuring (the web view holds none of it
		// then) nor under /_pi-roam/ (Opus, the recovery's review round 1: no row pinned it).
		WindowState[] states = [.. SigningIn, SignedOut, Fallback(FallbackReason.Crashed), Shown()];
		foreach (var state in states)
			Assert.AreEqual("/w/pi/s/1", new WindowMachine(state, false, "/before").Take(gone).Next.Route, $"{state}");
		Assert.AreEqual("/before", new WindowMachine(Measuring, false, "/before").Take(gone).Next.Route);
		Assert.AreEqual("/before", new WindowMachine(Shown(), false, "/before")
			.Take(new WindowEvent.BrowserGone("/_pi-roam/signed-in")).Next.Route);
		// A sign-in starts again in the new web view, once.
		foreach (var state in SigningIn)
		{
			AssertNext(state, gone, Connecting, [recreate, new WindowEffect.Ask()], recovers: true);
			AssertNext(state, gone, new WindowState.Fallback(state.Pi, FallbackReason.Crashed, false), Nothing,
				recovered: true);
		}
		// Anywhere else (and the recovered fallback above) the web view is only noted gone; under the fallback, no
		// document. A browser that ends at each start waits for the person (the shared rows since round 15).
		foreach (var state in new[] { Measuring, SignedOut })
		{
			AssertNext(state, gone, state, Nothing);
			AssertNext(state, gone, state, Nothing, recovered: true);
		}
		// A hello owed to a document of the dead web view goes with it.
		AssertNext(Owed, gone, Measuring, Nothing);
		AssertNext(Fallback(FallbackReason.NotReady, document: true), gone, Fallback(FallbackReason.NotReady), Nothing);
		foreach (var state in new WindowState[] { Measuring, SignedOut, Fallback(FallbackReason.NotReady), Shown() })
		{
			bool page = state is WindowState.Shown;
			Assert.AreEqual(!page, new WindowMachine(state, false, null).Take(gone).Next.WebViewGone, $"{state}");
		}
		// The recovered rows, of a sign-in step and of a page, note it gone too.
		foreach (var state in new[] { Connecting, Loads })
			Assert.IsTrue(new WindowMachine(state, true, null).Take(gone).Next.WebViewGone, $"{state}");
	}

	[TestMethod]
	public void AKeptSignedOutGoesWithTheDocumentACrashOrTheBrowsersEndEnded()
	{
		// The shared rows drop it at a crash's reload, a new web view's load, a sign-in and a fallback with no document,
		// which the fallback a crash or the browser's end reaches is, and when the fallback's document goes. A lost
		// Pi's fallback over the page keeps it: the page goes on.
		var kept = Shown(navigating: true) with { SignedOutMeanwhile = true };
		var (crashed, _) = new WindowMachine(kept, true, null).Take(new WindowEvent.Crashed());
		Assert.IsTrue(crashed.State is WindowState.Fallback { SignedOutMeanwhile: false });
		var (gone, _) = new WindowMachine(kept, true, null).Take(new WindowEvent.BrowserGone(null));
		Assert.IsTrue(gone.State is WindowState.Fallback { SignedOutMeanwhile: false });
		var (lost, _) = new WindowMachine(kept, true, null).Take(new WindowEvent.Lost(null));
		Assert.IsTrue(lost.State is WindowState.Fallback { SignedOutMeanwhile: true }, "the page goes on");
		var (crashedLater, _) = lost.Take(new WindowEvent.Crashed());
		Assert.IsTrue(crashedLater.State is WindowState.Fallback { SignedOutMeanwhile: false });
		Assert.AreEqual(new WindowState.SignedOut(Pi), lost.Take(Ended).Next.State);
	}

	[TestMethod]
	public void TheNextNeedMakesTheNewWebView()
	{
		// The person's Sign in or Reload, and the load once measured; the web view no longer gone after.
		var gone = new WindowMachine(SignedOut, false, "/w/pi") { WebViewGone = true };
		var (signedIn, effects) = gone.Take(new WindowEvent.SignInStarted(null));
		CollectionAssert.AreEqual(
			new WindowEffect[] { new WindowEffect.GiveAgain(), new WindowEffect.Recreate(), new WindowEffect.Ask() },
			effects.ToArray());
		Assert.IsFalse(signedIn.WebViewGone);
		var (measured, loads) = (gone with { State = Measuring }).Take(new WindowEvent.Measured());
		WindowEffect[] load = [new WindowEffect.Recreate(), new WindowEffect.Load(Pi, "/w/pi")];
		CollectionAssert.AreEqual(load, loads.ToArray());
		Assert.IsFalse(measured.WebViewGone);
		// Not gone: no new one.
		CollectionAssert.AreEqual(
			new WindowEffect[] { new WindowEffect.GiveAgain(), new WindowEffect.Ask() },
			new WindowMachine(SignedOut, false, null).Take(new WindowEvent.SignInStarted(null)).Effects.ToArray());
	}

	[TestMethod]
	public void ThePiLostIsWaitedForOnceThenTheFallbackWithShowAnywayOverAPage()
	{
		var lost = new WindowEvent.Lost("/w/pi");
		foreach (var state in new WindowState[] { Shown(), Loading(3), Loading(null, document: false) })
		{
			var (next, effects) = new WindowMachine(state, false, null).Take(lost);
			Assert.AreEqual(WaitingForPi, next.State);
			Assert.IsTrue(next.Recovered);
			Assert.AreEqual("/w/pi", next.Route);
			CollectionAssert.AreEqual(
				new WindowEffect[] { new WindowEffect.GiveAgain(), new WindowEffect.Wait() }, effects.ToArray());
		}
		AssertNext(Shown(), lost, Fallback(FallbackReason.Unreachable, document: true), Again, recovered: true);
		AssertNext(Loading(3), lost, Fallback(FallbackReason.Unreachable, document: true), Again, recovered: true);
		AssertNext(Loading(null, document: false), lost, Fallback(FallbackReason.Unreachable), Again, recovered: true);
		foreach (var state in BeforeADocument) AssertNext(state, lost, state, Nothing);
	}

	[TestMethod]
	public void UnderTheFallbackThePagesHandshakeAndALostPiChangeNothing()
	{
		// Opus, the recovery's review round 1: no row pinned these, and a lost Pi under the fallback that signed in
		// again passed every test. Its navigation, commits and retry are followed for Show anyway (other rows).
		WindowEvent[] events =
		[
			new WindowEvent.Lost("/w/pi"), new WindowEvent.CutOff(), new WindowEvent.Hello(),
			new WindowEvent.ForeignHello(), new WindowEvent.Bye(), Ready(9), new WindowEvent.Said(9),
			new WindowEvent.Slow(), new WindowEvent.SignedOut(9),
		];
		var fallbacks = new[] { Fallback(FallbackReason.Unreachable, document: true), Fallback(FallbackReason.NotReady) };
		foreach (var fallback in fallbacks)
		{
			foreach (var @event in events)
			{
				AssertNext(fallback, @event, fallback, Nothing, recovered: true);
				Assert.AreEqual(
					"/before", new WindowMachine(fallback, true, "/before").Take(@event).Next.Route, $"{@event}");
			}
		}
	}

	[TestMethod]
	public void APageShownGivesTheRecoveryBack()
	{
		AssertNext(Loading(4), Ready(4), Shown(4), Nothing, recovered: true, recovers: false);
		AssertNext(Loading(4, navigating: true, readyMeanwhile: true), Ended, Shown(4), Nothing, recovered: true,
			recovers: false);
		AssertNext(Loading(4) with { Slow = true }, new WindowEvent.ShowAnyway(), new WindowState.Shown(Pi, null),
			Nothing, recovered: true, recovers: false);
	}

	[TestMethod]
	public void AFailedScriptIsOwedToANavigationsEndElseAskedOnceAndItsFailureCoversNoMore()
	{
		var failed = new WindowEvent.ScriptFailed();
		AssertNext(Loading(3, navigating: true), failed, Loading(3, navigating: true) with { Retry = Retry.Owed },
			Nothing);
		AssertNext(Loading(3, navigating: true) with { Retry = Retry.Owed }, Ended,
			Loading(3) with { Retry = Retry.Asking }, Hello);
		AssertNext(Loading(3), failed, Loading(3) with { Retry = Retry.Asking }, Hello);
		AssertNext(Loading(3) with { Retry = Retry.Asking }, new WindowEvent.Delivered(), Loading(3), Nothing);
		// The fresh hello failed too: a covered page gets the fallback, a shown one stays and asks no more.
		AssertNext(Loading(3) with { Retry = Retry.Asking }, failed,
			Fallback(FallbackReason.NotReady, document: true), Nothing);
		AssertNext(Shown() with { Retry = Retry.Asking }, failed, Shown() with { Retry = Retry.Asking }, Nothing);
		// A commit's hello carries it.
		AssertNext(Shown() with { Retry = Retry.Owed }, DocumentSettled, Loading(null), Hello);
		foreach (var state in BeforeADocument) AssertNext(state, failed, state, Nothing);
	}

	[TestMethod]
	public void ShowAnywayShowsThePageWithoutTheBridgeUntilItsNextHelloOrACommit()
	{
		var anyway = new WindowEvent.ShowAnyway();
		var silent = new WindowState.Shown(Pi, null) { Navigating = true, Retry = Retry.Owed };
		AssertNext(Loading(3, navigating: true) with { Slow = true, Retry = Retry.Owed }, anyway, silent, Nothing);
		AssertNext(Fallback(FallbackReason.NotReady, document: true) with { Navigating = true, Retry = Retry.Owed },
			anyway, silent, Nothing);
		Assert.IsFalse(silent.SpeaksBridge);
		// Only over a document of the Pi, and not before the 8 s.
		foreach (var state in new WindowState[]
		{
			Loading(3), Loading(3, document: false) with { Slow = true }, Fallback(FallbackReason.Crashed),
			Shown(), SignedOut, Measuring,
		})
			AssertNext(state, anyway, state, Nothing);
		// A bye covers it and the app stays silent; the page's hello ends the silence, as does a commit.
		var covered = Loading(null) with { Silent = true };
		AssertNext(new WindowState.Shown(Pi, null), new WindowEvent.Bye(), covered, Again);
		Assert.IsFalse(covered.SpeaksBridge);
		AssertNext(covered, new WindowEvent.Bye(), covered, Again);
		AssertNext(covered, new WindowEvent.Hello(), Loading(null), Hello);
		AssertNext(covered, DocumentSettled, Loading(null), Hello);
		AssertNext(new WindowState.Shown(Pi, null), new WindowEvent.Hello(), Loading(null), Hello);
	}

	[TestMethod]
	public void TheEightSecondsMarkACoveredPageSlowKeptAcrossItsDocuments()
	{
		var slow = new WindowEvent.Slow();
		AssertNext(Loading(3), slow, Loading(3) with { Slow = true }, Nothing);
		foreach (var state in new WindowState[] { Shown(), SignedOut, Measuring, Fallback(FallbackReason.Crashed) })
			AssertNext(state, slow, state, Nothing);
		// The timer runs while the window stays in loading: a new document there, or a crash's reload, keeps it.
		AssertNext(Loading(3) with { Slow = true }, DocumentSettled, Loading(null) with { Slow = true }, Hello);
		AssertNext(Loading(3) with { Slow = true }, new WindowEvent.Crashed(), Loads with { Slow = true },
			[new WindowEffect.GiveAgain(), new WindowEffect.Reload(Pi, "/")], recovers: true);
		// Entering it again starts anew.
		Assert.AreEqual(Loading(null), After(Loading(4) with { Slow = true }, Ready(4), new WindowEvent.Bye()));
	}

	[TestMethod]
	public void TheCoverSaysWhatHappenedAndOffersShowAnywayOverADocumentOfThePi()
	{
		Assert.AreEqual(FallbackReason.NotReady, (Loading(3) with { Slow = true }).Trouble);
		Assert.IsTrue((Loading(3) with { Slow = true }).OffersShowAnyway);
		Assert.IsFalse((Loading(3, document: false) with { Slow = true }).OffersShowAnyway);
		Assert.IsNull(Loading(3).Trouble);
		Assert.AreEqual(FallbackReason.SignInRefused, Fallback(FallbackReason.SignInRefused).Trouble);
		Assert.IsFalse(Fallback(FallbackReason.SignInRefused).OffersShowAnyway);
		Assert.IsTrue(Fallback(FallbackReason.Unreachable, document: true).OffersShowAnyway);
		foreach (var state in BeforeADocument.Append(Shown())) Assert.IsNull(state.Trouble, state.ToString());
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
			bool signedIn = state is WindowState.Measuring or WindowState.Loading or WindowState.Shown or
				WindowState.Fallback;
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
