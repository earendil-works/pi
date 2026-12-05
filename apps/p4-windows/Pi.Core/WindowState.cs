// What the window shows, as one explicit state machine (owner, 2026-11-30 and 2026-12-04): a pure function from the
// state and an event to the next state and its effects. The states, events, effects and debug strings are the ones the
// macOS app has, as ERNDL-1474 writes them ("The window's states (macOS and Windows apps)"); what this app derives from
// WebView2 (its navigation ids: NavigationIds.cs) stays beside the table, in PageModel. The window covers the page in
// every state but `Shown`, and while covered shows the state's debug string, with a progress indicator while it is on
// its way to the page (`Describe`, `Loads`), and in `SignedOut` that it is signed out of Pi, with Sign in. The fallback
// for a Pi that cannot be reached is ERNDL-1185 (on ERNDL-1474's section 5: ERNDL-1214).
//
//   Connecting     the channel is asked for the Pi's origin
//   WaitingForPi   no Pi answered, or the sign-in failed: asked again after a second
//   Opening        the Pi's `/_p4/signed-in` loads, a document of the Pi's origin the sign-in's scripts run in
//   Checking       a script there checks the sign-in the web view keeps (`localStorage["p4.sign-in"]`)
//   Redeeming      none kept, or refused: a script there redeems an owner link the channel gave, and keeps the sign-in
//   SignedOut      the page said it holds no sign-in (`signedOut`): covered, with Sign in
//   Measuring      signed in, waiting for the window's first safe areas before the Pi's root loads
//   Loading        a document of the Pi loads or is there, covered; a navigation away from it may be under way
//   Shown          the page is on screen; a navigation away from it may be under way
//
// Signing in follows p4 (owner, 2026-12-04): the web view keeps one sign-in per Pi in its origin's storage, as a p4
// browser does, and reuses it while `/_p4/signed-in` accepts it; it redeems an owner link only when none is kept or the
// kept one is refused (twice refused, the window waits for the Pi and starts over). One sign-in at a time: a
// `SignInStarted` while one is under way changes nothing.
//
// The cover follows the bridge's rules (ERNDL-1474, section 4, "The host"; the shared traces in
// `apps/p4/plugins/host-bridge/test/fixture/conformance.json` run against this machine and the bridge's numbers):
//
// - The window covers the page at each commit, at each page `hello` in any version and at each `bye`. A commit and a
//   page `hello` in the app's version have the app send its `hello` (`WindowEffect.Hello`), whose number the state
//   then waits for (`WindowEvent.Said`): only a `ready` with that number or a later one shows the page, an older one is
//   for a `hello` before (maybe the document before's). A `bye` and a `hello` in another version drop what the window
//   waits for: nothing shows the page until a `ready` answers a `hello` the app sends later. Never after a timer.
// - Which document a message belongs to is told by number, never by when it came: WebView2 tells of a commit
//   (`ContentLoading`) in no order with the page's messages, so the app says `hello` after each commit, and the new
//   document's `ready` to it is the one that counts. The page's own messages come in order on one channel, a document's
//   `bye` at its `pagehide` before the next document's `hello` (measured over 16 navigations: reloads, links, Back and
//   Forward, replaces; ERNDL-1474, section 4). The limit: a `bye` of the document before that came after the next one's
//   `hello` would drop the ask, and the page would stay covered until a later `hello`.
// - The page is shown on a `ready` that counts with no navigation away from it under way. A `ready` during such a
//   navigation is kept, also when another navigation replaces it (the page says `ready` once per `hello`, and a
//   navigation cancelled fires no `pagehide`, so no new `hello` comes): the document is shown once no navigation may
//   still commit (`Settled`: a replaced one may too). A commit, a page `hello` (any version) and a `bye` drop it.
// - The page is given the pointer again after each `hello` the app sends, at each `bye`, at a `hello` in another
//   version and at a sign-in's start (`WindowEffect.GiveAgain`), its answers before forgotten.
// - A page with no sign-in says so (the bridge's `signedOut`, capability `signIn`, ERNDL-1474, section 6) after each
//   `hello` the app sends, before its `ready`: shown, or loading a document of the Pi that is there, the window goes
//   to `SignedOut`, which nothing but a sign-in leaves (the `ready` that follows keeps the cover). Until a document of
//   the Pi committed, one counts for nothing (a crashed or replaced document's, or the new one's before its commit):
//   the commit sends another `hello`, which a page with no sign-in answers with `signedOut` again. The limits: until
//   p4's base reloads a page whose sign-in the server refuses, such a page shows itself signed out in place and says
//   nothing, and the window stays shown on it; and a `signedOut` carries no number, so one of the document before
//   that WebView2 hands over after the next document's commit signs that document out too.
//
// Trust. A document of the Pi is one on its origin, no error page and no `about:` page (`Document`); in `Loading` one
// committed since the load, whichever navigation committed it: answering the latest `hello`, it is shown, or kept while
// a navigation away is under way. A commit while signing in counts for nothing (the document before the sign-in),
// except in `Opening`, whose commit is the sign-in's document; while measuring, a document of the Pi that commits is
// owed the app's `hello`. The bridge speaks with the Pi only once signed in (`TrustedOrigin`); the navigation decider
// follows the state's `Pi` (PageNavigation). The latest navigation failing as if the Pi were gone signs in again only
// when no document of the Pi is there (the root's load failed, an error page), once no navigation may still commit; a
// navigation another replaced fails no sign-in itself, except that its failure cuts off the document it committed
// (`CutOff`, `LostThePi`). A Pi that went away, or a web view whose process ended, starts a sign-in: the document it
// showed is trusted no more, and its `ready` counts for nothing until a document commits since.
namespace Pi.Core;

/// <summary>What the window shows.</summary>
public abstract record WindowState
{
	/// <summary>The channel is asked for the Pi's origin.</summary>
	public sealed record Connecting : WindowState;

	/// <summary>No Pi answered, or the sign-in failed: the channel is asked again after a second.</summary>
	public sealed record WaitingForPi : WindowState;

	/// <summary>
	/// The Pi at <paramref name="Origin"/>'s <c>/_p4/signed-in</c> loads; <paramref name="Document"/>: the latest commit
	/// since was a document of the Pi.
	/// </summary>
	public sealed record Opening(Uri Origin, bool Document) : WindowState;

	/// <summary>
	/// A script in the Pi at <paramref name="Origin"/>'s <c>/_p4/signed-in</c> checks the sign-in kept.
	/// </summary>
	public sealed record Checking(Uri Origin) : WindowState;

	/// <summary>
	/// A script there redeems an owner link of the Pi at <paramref name="Origin"/>; <paramref name="RefusedOnce"/>: the
	/// Pi refused one link already.
	/// </summary>
	public sealed record Redeeming(Uri Origin, bool RefusedOnce) : WindowState;

	/// <summary>
	/// The page of the Pi at <paramref name="Origin"/> said it holds no sign-in: covered, with Sign in.
	/// </summary>
	public sealed record SignedOut(Uri Origin) : WindowState;

	/// <summary>
	/// Signed in to the Pi at <paramref name="Origin"/>; its root loads once the window is measured.
	/// <paramref name="HelloOwed"/>: a document of the Pi committed or said <c>hello</c> meanwhile, so the app says
	/// <c>hello</c> once it has values to say it with.
	/// </summary>
	public sealed record Measuring(Uri Origin, bool HelloOwed) : WindowState;

	/// <summary>
	/// The page of the Pi at <paramref name="Origin"/> loads, covered. <paramref name="Document"/>: a document of the Pi
	/// committed since the load is there (none: nothing committed yet, an error page or an <c>about:</c> page, which
	/// never say ready). <paramref name="CutOff"/>: the navigation that committed it failed as if the Pi were gone, so
	/// it may never say ready. <paramref name="Asked"/>: the number of the latest <c>hello</c> the app sent, while its
	/// <c>ready</c> is awaited (none: no <c>ready</c> counts).
	/// </summary>
	public sealed record Loading(Uri Origin, bool Document, bool CutOff, long? Asked, NavigationState Navigation)
		: WindowState;

	/// <summary>
	/// The page of the Pi at <paramref name="Origin"/> is on screen, having answered the <c>hello</c> numbered
	/// <paramref name="Asked"/>; <paramref name="Navigating"/>: a navigation away from it is under way.
	/// </summary>
	public sealed record Shown(Uri Origin, long Asked, bool Navigating) : WindowState;

	/// <summary>The Pi the window signs in to or shows: none while connecting or waiting for a Pi.</summary>
	public Uri? Pi => this switch
	{
		Opening opening => opening.Origin,
		Checking checking => checking.Origin,
		Redeeming redeeming => redeeming.Origin,
		SignedOut signedOut => signedOut.Origin,
		Measuring measuring => measuring.Origin,
		Loading loading => loading.Origin,
		Shown shown => shown.Origin,
		_ => null,
	};

	/// <summary>
	/// The Pi whose page the bridge speaks with (its messages taken, the values sent): only once signed in, while
	/// measuring, loading or shown.
	/// </summary>
	public Uri? TrustedOrigin => this switch
	{
		Measuring measuring => measuring.Origin,
		Loading loading => loading.Origin,
		Shown shown => shown.Origin,
		_ => null,
	};

	/// <summary>Whether a sign-in is under way: connecting, waiting for a Pi, opening, checking or redeeming.</summary>
	public bool SigningIn => this is Connecting or WaitingForPi or Opening or Checking or Redeeming;

	/// <summary>Whether the window shows a progress indicator under the cover: it is on its way to the page.</summary>
	public bool Loads => this is not (WaitingForPi or SignedOut or Shown);

	/// <summary>
	/// The state as a plain debug string, the same words as the macOS app's (the cover shows it; shown, it is gone).
	/// </summary>
	public string Describe() => this switch
	{
		Connecting => "connecting",
		WaitingForPi => "waiting for Pi",
		Opening => "opening the sign-in",
		Checking => "checking the sign-in",
		Redeeming => "redeeming an owner link",
		SignedOut => "signed out",
		Measuring => "measuring the window",
		Loading loading => "loading: " + (loading.Document ? "document" : "no document") +
			(loading.CutOff ? ", cut off" : "") +
			(loading.Asked is { } asked ? $", asked {asked}" : "") +
			loading.Navigation switch
			{
				NavigationState.UnderWay { ReadyMeanwhile: true } => ", navigating, ready meanwhile",
				NavigationState.UnderWay => ", navigating",
				_ => "",
			},
		Shown { Navigating: true } => "shown, navigating",
		_ => "shown",
	};
}

/// <summary>Whether a navigation away from the loading document is under way.</summary>
public abstract record NavigationState
{
	/// <summary>None.</summary>
	public sealed record None : NavigationState;

	/// <summary>One is under way; the document there said a <c>ready</c> that counts meanwhile, or not.</summary>
	public sealed record UnderWay(bool ReadyMeanwhile) : NavigationState;
}

/// <summary>What the script that checks the sign-in kept found (<see cref="WindowEffect.Check"/>).</summary>
public enum SignInCheck
{
	/// <summary>The Pi accepts the sign-in kept.</summary>
	Valid,

	/// <summary>None is kept.</summary>
	None,

	/// <summary>The Pi refused the sign-in kept (401), which the script forgot.</summary>
	Refused,

	/// <summary>The check could not be made (the document gone, no answer, another answer).</summary>
	Failed,
}

/// <summary>What the script that redeems an owner link did (<see cref="WindowEffect.Redeem"/>).</summary>
public enum Redemption
{
	/// <summary>The Pi signed the web view in, and the sign-in is kept.</summary>
	Kept,

	/// <summary>The Pi refused the owner link (403).</summary>
	Refused,

	/// <summary>No link from the channel, the document gone, no answer, another answer.</summary>
	Failed,
}

/// <summary>What happened, as the window's state machine takes it.</summary>
public abstract record WindowEvent
{
	/// <summary>
	/// A sign-in starts: after the Pi went away, the page's process ended or a refused load, or at the person's Sign in;
	/// <paramref name="AfterAWait"/>: the channel is asked only after the wait for a Pi.
	/// </summary>
	public sealed record SignInStarted(bool AfterAWait) : WindowEvent;

	/// <summary>The channel answered the Pi's <paramref name="Origin"/>.</summary>
	public sealed record Connected(Uri Origin) : WindowEvent;

	/// <summary>No Pi answered the channel.</summary>
	public sealed record NoPi : WindowEvent;

	/// <summary>The wait for a Pi is over.</summary>
	public sealed record Waited : WindowEvent;

	/// <summary>
	/// The check of the sign-in kept found <paramref name="Result"/>; <paramref name="AlreadyMeasured"/>: the window
	/// has its safe areas (read only for a valid one, which loads the root then).
	/// </summary>
	public sealed record Checked(SignInCheck Result, bool AlreadyMeasured) : WindowEvent;

	/// <summary>
	/// The owner link's redemption did <paramref name="Result"/>; <paramref name="AlreadyMeasured"/>: the window has
	/// its safe areas (read only for a sign-in kept, which loads the root then).
	/// </summary>
	public sealed record Redeemed(Redemption Result, bool AlreadyMeasured) : WindowEvent;

	/// <summary>The window has its first safe areas.</summary>
	public sealed record Measured : WindowEvent;

	/// <summary>
	/// WebView2 refused to load the sign-in's document or the Pi's root at once: no navigation started for it (this
	/// app's platform event).
	/// </summary>
	public sealed record LoadRefused : WindowEvent;

	/// <summary>A navigation of the top-level document started.</summary>
	public sealed record NavigationStarted : WindowEvent;

	/// <summary>
	/// A new document committed: a document of the Pi if <paramref name="Document"/> (on its origin, no error page, no
	/// <c>about:</c> page). <paramref name="Settled"/>: with it, no navigation since the latest load may still commit,
	/// which ends the wait.
	/// </summary>
	public sealed record Committed(bool Document, bool Settled) : WindowEvent;

	/// <summary>
	/// A navigation ended: without a commit (cancelled, failed, a download), or after one (then nothing changes);
	/// <paramref name="Settled"/>: with it, no navigation since the latest load may still commit, which ends the wait
	/// (one that may, a replaced one too, could still bring another document).
	/// </summary>
	public sealed record NavigationEnded(bool Settled) : WindowEvent;

	/// <summary>The navigation that committed the document there failed as if the Pi were gone.</summary>
	public sealed record CutOff : WindowEvent;

	/// <summary>The page's bridge said <c>hello</c> in the app's version.</summary>
	public sealed record Hello : WindowEvent;

	/// <summary>The page's bridge said <c>hello</c> in another version: it speaks nothing the app does.</summary>
	public sealed record ForeignHello : WindowEvent;

	/// <summary>The page's bridge said <c>bye</c>: the document is going away, or its bridge stopped.</summary>
	public sealed record Bye : WindowEvent;

	/// <summary>The page said the values numbered <paramref name="Sequence"/> (or newer) are on screen.</summary>
	public sealed record Ready(long Sequence) : WindowEvent;

	/// <summary>
	/// The app sent its <c>hello</c> numbered <paramref name="Number"/> (<see cref="WindowEffect.Hello"/>).
	/// </summary>
	public sealed record Said(long Number) : WindowEvent;

	/// <summary>The page's bridge said <c>signedOut</c>: the page holds no sign-in.</summary>
	public sealed record SignedOut : WindowEvent;
}

/// <summary>What the window does after a transition; each async one's result comes back as an event.</summary>
public abstract record WindowEffect
{
	/// <summary>Ask the channel for the Pi's origin: <c>Connected</c> or <c>NoPi</c>.</summary>
	public sealed record Ask : WindowEffect;

	/// <summary>Wait a second for a Pi: <c>Waited</c>.</summary>
	public sealed record Wait : WindowEffect;

	/// <summary>Load <paramref name="Origin"/>'s <c>/_p4/signed-in</c> (PageSignIn): navigation events.</summary>
	public sealed record Open(Uri Origin) : WindowEffect;

	/// <summary>
	/// Check the sign-in kept, in the Pi at <paramref name="Origin"/>'s document there: <c>Checked</c>.
	/// </summary>
	public sealed record Check(Uri Origin) : WindowEffect;

	/// <summary>
	/// Ask the channel for an owner link and redeem it in the Pi at <paramref name="Origin"/>'s document there, keeping
	/// the sign-in: <c>Redeemed</c>.
	/// </summary>
	public sealed record Redeem(Uri Origin) : WindowEffect;

	/// <summary>Load <paramref name="Origin"/>'s root: navigation events.</summary>
	public sealed record Load(Uri Origin) : WindowEffect;

	/// <summary>
	/// Send the app's <c>hello</c> with the current values and a new number, and tell it (<c>Said</c>).
	/// </summary>
	public sealed record Hello : WindowEffect;

	/// <summary>
	/// Give the page the pointer again, its answers before forgotten: after a <c>hello</c> the page answers anew; a
	/// bridge that ended, or one of another version, answers no more.
	/// </summary>
	public sealed record GiveAgain : WindowEffect;
}

/// <summary>The window's state machine.</summary>
public static class WindowStates
{
	/// <summary>
	/// The state after <paramref name="event"/> in <paramref name="state"/>, and what the window does then.
	/// </summary>
	public static (WindowState State, IReadOnlyList<WindowEffect> Effects) Next(WindowState state, WindowEvent @event) =>
		@event is WindowEvent.SignInStarted started
			? (state.SigningIn ? NoEffects(state) : SignInStarts(started.AfterAWait))
			: state switch
			{
				WindowState.Connecting => Connecting(state, @event),
				WindowState.WaitingForPi => @event is WindowEvent.Waited ? Asks() : NoEffects(state),
				WindowState.Opening opening => Opening(opening, @event),
				WindowState.Checking checking => Checking(checking, @event),
				WindowState.Redeeming redeeming => Redeeming(redeeming, @event),
				WindowState.Measuring measuring => Measuring(measuring, @event),
				WindowState.Loading loading => Page(loading, loading.Origin, @event),
				WindowState.Shown shown => Page(shown, shown.Origin, @event),
				// Nothing but a sign-in moves it.
				WindowState.SignedOut => NoEffects(state),
				_ => NoEffects(state),
			};

	/// <summary>
	/// Whether the window lost its Pi after a navigation committed or ended, in <paramref name="state"/>, and signs in
	/// again: covered with no navigation under way and none since the latest load that may still commit (a replaced one
	/// may yet bring a document of the Pi: <see cref="NavigationIds.Pending"/>), and either no document of the Pi is
	/// there (the root's load failed with no commit, or WebView2's error page committed: not
	/// <see cref="WindowState.Loading.Document"/>; another navigation's document of the Pi there is asked and shown
	/// instead) and the latest navigation failed as if the Pi were gone (<see cref="NavigationIds.LatestUnreachable"/>),
	/// or the document there was cut off before it was shown (<see cref="WindowState.Loading.CutOff"/>), in whichever
	/// order its failure and the end of a navigation away from it came. A navigation that ends in a download commits
	/// nothing and leaves the window's document there, shown or still covered. A load of the document cancelled by a
	/// newer navigation (WebView2's <c>OperationCanceled</c>) cuts nothing off: no sign of a Pi gone, and not measured.
	/// </summary>
	public static bool LostThePi(WindowState state, NavigationIds navigations) =>
		state is WindowState.Loading { Navigation: NavigationState.None } loading && !navigations.Pending &&
		((navigations.LatestUnreachable && !loading.Document) || loading.CutOff);

	/// <summary>
	/// <paramref name="state"/>, with nothing to do: the state unchanged, or a new one with no effects.
	/// </summary>
	static (WindowState, IReadOnlyList<WindowEffect>) NoEffects(WindowState state) => (state, []);

	/// <summary>
	/// A sign-in starts, the page given the pointer again: the channel asked at once, or after the wait for a Pi.
	/// </summary>
	static (WindowState, IReadOnlyList<WindowEffect>) SignInStarts(bool afterAWait) => afterAWait
		? (new WindowState.WaitingForPi(), [new WindowEffect.GiveAgain(), new WindowEffect.Wait()])
		: (new WindowState.Connecting(), [new WindowEffect.GiveAgain(), new WindowEffect.Ask()]);

	static (WindowState, IReadOnlyList<WindowEffect>) Asks() => (new WindowState.Connecting(), [new WindowEffect.Ask()]);

	static (WindowState, IReadOnlyList<WindowEffect>) Waits() =>
		(new WindowState.WaitingForPi(), [new WindowEffect.Wait()]);

	static (WindowState, IReadOnlyList<WindowEffect>) Connecting(WindowState state, WindowEvent @event) => @event switch
	{
		WindowEvent.Connected connected => (
			new WindowState.Opening(connected.Origin, false), [new WindowEffect.Open(connected.Origin)]),
		WindowEvent.NoPi => Waits(),
		_ => NoEffects(state),
	};

	/// <summary>
	/// The sign-in's document loads: checked once no navigation may still commit and a document of the Pi is there; a
	/// Pi that sent none (an error page, a refused load) is waited for.
	/// </summary>
	static (WindowState, IReadOnlyList<WindowEffect>) Opening(WindowState.Opening opening, WindowEvent @event) =>
		@event switch
		{
			WindowEvent.Committed committed => NoEffects(opening with { Document = committed.Document }),
			WindowEvent.NavigationEnded { Settled: true } when opening.Document => (
				new WindowState.Checking(opening.Origin), [new WindowEffect.Check(opening.Origin)]),
			WindowEvent.NavigationEnded { Settled: true } or WindowEvent.LoadRefused => Waits(),
			_ => NoEffects(opening),
		};

	static (WindowState, IReadOnlyList<WindowEffect>) Checking(WindowState.Checking checking, WindowEvent @event) =>
		@event switch
		{
			WindowEvent.Checked { Result: SignInCheck.Valid } valid => SignedIn(checking.Origin, valid.AlreadyMeasured),
			WindowEvent.Checked { Result: SignInCheck.None or SignInCheck.Refused } => (
				new WindowState.Redeeming(checking.Origin, false), [new WindowEffect.Redeem(checking.Origin)]),
			WindowEvent.Checked => Waits(),
			_ => NoEffects(checking),
		};

	/// <summary>An owner link redeemed: signed in; refused, a fresh one once, then the wait for a Pi.</summary>
	static (WindowState, IReadOnlyList<WindowEffect>) Redeeming(WindowState.Redeeming redeeming, WindowEvent @event) =>
		@event switch
		{
			WindowEvent.Redeemed { Result: Redemption.Kept } kept => SignedIn(redeeming.Origin, kept.AlreadyMeasured),
			WindowEvent.Redeemed { Result: Redemption.Refused } when !redeeming.RefusedOnce => (
				redeeming with { RefusedOnce = true }, [new WindowEffect.Redeem(redeeming.Origin)]),
			WindowEvent.Redeemed => Waits(),
			_ => NoEffects(redeeming),
		};

	/// <summary>Signed in to <paramref name="origin"/>: its root loads, once the window is measured.</summary>
	static (WindowState, IReadOnlyList<WindowEffect>) SignedIn(Uri origin, bool measured) => measured
		? LoadsTheRoot(origin, [])
		: NoEffects(new WindowState.Measuring(origin, false));

	/// <summary>
	/// The root of the Pi at <paramref name="origin"/> loads: nothing committed yet, its navigation under way; then
	/// <paramref name="after"/>.
	/// </summary>
	static (WindowState, IReadOnlyList<WindowEffect>) LoadsTheRoot(Uri origin, IReadOnlyList<WindowEffect> after) => (
		new WindowState.Loading(origin, false, false, null, new NavigationState.UnderWay(false)),
		[new WindowEffect.Load(origin), .. after]);

	/// <summary>
	/// Measured: the root loads, and the app says the <c>hello</c> a document of the Pi is owed. A document of the Pi
	/// that commits or says <c>hello</c> meanwhile is owed one; a <c>bye</c> or a <c>hello</c> in another version drops
	/// it.
	/// </summary>
	static (WindowState, IReadOnlyList<WindowEffect>) Measuring(WindowState.Measuring measuring, WindowEvent @event) =>
		@event switch
		{
			WindowEvent.Measured => LoadsTheRoot(measuring.Origin, measuring.HelloOwed ? [new WindowEffect.Hello()] : []),
			WindowEvent.Committed { Document: true } or WindowEvent.Hello => NoEffects(
				measuring with { HelloOwed = true }),
			WindowEvent.ForeignHello or WindowEvent.Bye => NoEffects(measuring with { HelloOwed = false }),
			_ => NoEffects(measuring),
		};

	/// <summary>
	/// The page of the Pi at <paramref name="origin"/> loading or shown: the host bridge's rules, and a page with no
	/// sign-in.
	/// </summary>
	static (WindowState, IReadOnlyList<WindowEffect>) Page(WindowState state, Uri origin, WindowEvent @event) =>
		@event switch
		{
			// The root's navigation the state waited for never started: nothing is under way any more.
			WindowEvent.LoadRefused when state is WindowState.Loading loading => NoEffects(
				loading with { Navigation = new NavigationState.None() }),
			WindowEvent.NavigationStarted => NoEffects(state switch
			{
				// A navigation replacing one under way keeps what the document said meanwhile.
				WindowState.Loading loading => loading with
				{
					Navigation = new NavigationState.UnderWay(
						loading.Navigation is NavigationState.UnderWay { ReadyMeanwhile: true }),
				},
				WindowState.Shown shown => shown with { Navigating = true },
				_ => state,
			}),
			WindowEvent.Committed committed => Commit(state, origin, committed),
			WindowEvent.NavigationEnded { Settled: true } => NoEffects(state switch
			{
				WindowState.Loading
				{
					Navigation: NavigationState.UnderWay { ReadyMeanwhile: true }, Asked: { } asked,
				} loading => new WindowState.Shown(loading.Origin, asked, false),
				WindowState.Loading loading => loading with { Navigation = new NavigationState.None() },
				WindowState.Shown shown => shown with { Navigating = false },
				_ => state,
			}),
			// Shown, it said ready: a failure of its navigation cuts nothing off (NavigationIds.DocumentShown).
			WindowEvent.CutOff when state is WindowState.Loading loading => NoEffects(loading with { CutOff = true }),
			WindowEvent.Hello => Cover(state, new WindowEffect.Hello()),
			WindowEvent.ForeignHello or WindowEvent.Bye => Cover(state, new WindowEffect.GiveAgain()),
			WindowEvent.Ready ready => NoEffects(Ready(state, ready.Sequence)),
			WindowEvent.Said said => state switch
			{
				WindowState.Loading loading => (loading with { Asked = said.Number }, [new WindowEffect.GiveAgain()]),
				// Asked again after a failed script: still shown (no rule covers a page for the app's own `hello`).
				_ => (state, [new WindowEffect.GiveAgain()]),
			},
			// Only while a document of the Pi is there: loading with none, it counts for nothing.
			WindowEvent.SignedOut when state is WindowState.Shown or WindowState.Loading { Document: true } => NoEffects(
				new WindowState.SignedOut(origin)),
			_ => NoEffects(state),
		};

	/// <summary>
	/// A commit (<paramref name="committed"/>): a new document, covered and asked with the app's <c>hello</c>; the wait
	/// for the navigations ends once none may still commit.
	/// </summary>
	static (WindowState, IReadOnlyList<WindowEffect>) Commit(
		WindowState state, Uri origin, WindowEvent.Committed committed)
	{
		bool navigating = state is WindowState.Loading { Navigation: NavigationState.UnderWay }
			or WindowState.Shown { Navigating: true };
		// A navigation that may still commit keeps one under way (the latest after a replaced one's document, or a
		// replaced one after the latest's): its commit or end decides.
		var loading = new WindowState.Loading(origin, committed.Document, false, null,
			navigating && !committed.Settled ? new NavigationState.UnderWay(false) : new NavigationState.None());
		return (loading, [new WindowEffect.Hello()]);
	}

	/// <summary>
	/// The page covered at a page <c>hello</c> (any version) or a <c>bye</c>: what the window waited for and a
	/// <c>ready</c> kept dropped; then <paramref name="effect"/>.
	/// </summary>
	static (WindowState, IReadOnlyList<WindowEffect>) Cover(WindowState state, WindowEffect effect) => state switch
	{
		WindowState.Loading loading => (
			loading with
			{
				Asked = null,
				Navigation = loading.Navigation is NavigationState.UnderWay
					? new NavigationState.UnderWay(false)
					: new NavigationState.None(),
			},
			[effect]),
		WindowState.Shown shown => (
			new WindowState.Loading(shown.Origin, true, false, null,
				shown.Navigating ? new NavigationState.UnderWay(false) : new NavigationState.None()),
			[effect]),
		_ => NoEffects(state),
	};

	/// <summary>
	/// A ready for the values numbered <paramref name="sequence"/>: if it is the latest <c>hello</c>'s number or a later
	/// one and a document of the Pi is there, shows it, or keeps it while a navigation away is under way: also one
	/// another navigation committed while the latest was under way (it answered the latest <c>hello</c>: no error page,
	/// no document gone). Any other document's (one still there from before the load, an <c>about:</c> page) counts for
	/// nothing.
	/// </summary>
	static WindowState Ready(WindowState state, long sequence) => state switch
	{
		WindowState.Loading { Document: true, Asked: { } asked } loading when sequence >= asked =>
			loading.Navigation is NavigationState.UnderWay
				? loading with { Navigation = new NavigationState.UnderWay(true) }
				: new WindowState.Shown(loading.Origin, asked, false),
		_ => state,
	};
}
