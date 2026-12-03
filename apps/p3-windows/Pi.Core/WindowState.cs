// What the window shows, as one explicit state machine (owner, 2026-11-30; the same states and debug strings as the
// macOS app's): a pure function from the state and an event to the next state and its effects. The window covers the
// page in every state but `Shown`, and while covered shows the state's debug string, with a progress indicator while
// it loads (`Describe`, `Loads`). The fallback for a Pi that cannot be reached is ERNDL-1185.
//
//   SigningIn      the channel is asked for the Pi and an owner link
//   WaitingForPi   no Pi answered; asked again every second
//   Measuring      signed in, waiting for the window's first safe areas before the owner link loads
//   Loading        a document of the Pi loads or is there, covered; a navigation away from it may be under way
//   Shown          the page is on screen; a navigation away from it may be under way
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
//   navigation cancelled fires no `pagehide`, so no new `hello` comes): the document is shown once the latest
//   navigation ends without a commit. A commit, a page `hello` (any version) and a `bye` drop it.
// - The page is given the pointer again after each `hello` the app sends, at each `bye`, at a `hello` in another
//   version and at a sign-in's start (`WindowEffect.GiveAgain`), its answers before forgotten.
//
// Trust. A document of the Pi is one on its origin, no error page and no `about:` page, committed since the sign-in;
// only its `ready` is heard (PageModel). It is the window's (`Loading.Counts`):
//
// - when the latest navigation of this sign-in committed it;
// - when another navigation (a replaced one, or one an earlier sign-in started) committed it where the latest ended
//   without a document of its own: at its commit, or at that end (`WindowEvent.Adopted`);
// - once it answered the latest `hello` with `ready`, kept while the latest navigation is under way (ERNDL-1474,
//   section 4).
//
// The latest navigation failing as if the Pi were gone signs in again only when no document of the Pi is there (the
// owner link's load failed, an error page). A navigation another replaced is not the one whose end counts
// (`NavigationIds`), except that its failure cuts off the document it committed (`LostThePi`). A Pi that went away, or
// a web view whose process ended, starts over at SigningIn: the document it showed is trusted no more, and its `ready`
// counts for nothing until a document commits since.
namespace Pi.Core;

/// <summary>What the window shows.</summary>
public abstract record WindowState
{
	/// <summary>The channel is asked for the Pi and an owner link.</summary>
	public sealed record SigningIn : WindowState;

	/// <summary>No Pi answered: the channel is asked again every second.</summary>
	public sealed record WaitingForPi : WindowState;

	/// <summary>
	/// Signed in to the Pi at <paramref name="Origin"/>; <paramref name="OwnerLink"/> loads once the window is measured.
	/// </summary>
	public sealed record Measuring(Uri Origin, Uri OwnerLink) : WindowState
	{
		/// <summary>Without the owner link, which signs a browser in: kept out of logs.</summary>
		public override string ToString() => $"Measuring {{ Origin = {Origin} }}";
	}

	/// <summary>
	/// A document of the Pi at <paramref name="Origin"/> loads, covered. <paramref name="Counts"/>: the document there
	/// is the window's (else, once the latest navigation ended without a document of its own, it is adopted, its ask
	/// kept); <paramref name="Asked"/>: the number of the latest <c>hello</c> the app sent, while its <c>ready</c> is
	/// awaited (none: no <c>ready</c> counts).
	/// </summary>
	public sealed record Loading(Uri Origin, bool Counts, long? Asked, NavigationState Navigation) : WindowState;

	/// <summary>The page of the Pi at <paramref name="Origin"/> is on screen.</summary>
	public sealed record Shown(Uri Origin, bool Navigating) : WindowState;

	/// <summary>The Pi whose page the window trusts: none while signing in or waiting for a Pi.</summary>
	public Uri? TrustedOrigin => this switch
	{
		Measuring measuring => measuring.Origin,
		Loading loading => loading.Origin,
		Shown shown => shown.Origin,
		_ => null,
	};

	/// <summary>Whether the window shows a progress indicator under the cover.</summary>
	public bool Loads => this is SigningIn or Measuring or Loading;

	/// <summary>
	/// The state as a plain debug string, the same words as the macOS app's (the cover shows it; shown, it is gone).
	/// </summary>
	public string Describe() => this switch
	{
		SigningIn => "signing in",
		WaitingForPi => "waiting for Pi",
		Measuring => "measuring the window",
		Loading loading => "loading: " + (loading.Counts ? "document" : "no document") +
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

/// <summary>What happened, as the window's state machine takes it.</summary>
public abstract record WindowEvent
{
	/// <summary>A sign-in starts: the first, or after the Pi went away or the page's process ended.</summary>
	public sealed record SignInStarted : WindowEvent;

	/// <summary>No Pi answered the channel.</summary>
	public sealed record NoPi : WindowEvent;

	/// <summary>
	/// The Pi at <paramref name="Origin"/> answered with <paramref name="OwnerLink"/>;
	/// <paramref name="AlreadyMeasured"/>: the window already has its safe areas.
	/// </summary>
	public sealed record SignedIn(Uri Origin, Uri OwnerLink, bool AlreadyMeasured) : WindowEvent
	{
		/// <summary>Without the owner link, which signs a browser in: kept out of logs.</summary>
		public override string ToString() => $"SignedIn {{ Origin = {Origin}, AlreadyMeasured = {AlreadyMeasured} }}";
	}

	/// <summary>The window has its first safe areas.</summary>
	public sealed record Measured : WindowEvent;

	/// <summary>A navigation of the top-level document started.</summary>
	public sealed record NavigationStarted : WindowEvent;

	/// <summary>
	/// A new document committed. <paramref name="Counts"/>: it is the window's (the latest navigation of this sign-in
	/// committed it and it is no error page, or another navigation did once the latest ended: PageModel); another
	/// becomes the window's by its adoption, or by its own <c>ready</c> to the latest <c>hello</c>.
	/// </summary>
	public sealed record Committed(bool Counts) : WindowEvent;

	/// <summary>
	/// A navigation ended: without a commit (cancelled, failed, a download), or after one (for the latest navigation's
	/// own document that changes nothing); <paramref name="Replaced"/>: a newer one had started.
	/// </summary>
	public sealed record NavigationEnded(bool Replaced) : WindowEvent;

	/// <summary>
	/// The latest navigation ended without a document of its own, and the document a replaced navigation committed
	/// there becomes the window's (<see cref="WindowStates.Adopts"/>).
	/// </summary>
	public sealed record Adopted : WindowEvent;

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
}

/// <summary>What the window does after a transition.</summary>
public abstract record WindowEffect
{
	/// <summary>Load <paramref name="Link"/> (the owner link).</summary>
	public sealed record Load(Uri Link) : WindowEffect
	{
		/// <summary>Without the owner link, which signs a browser in: kept out of logs.</summary>
		public override string ToString() => "Load";
	}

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
		@event switch
		{
			WindowEvent.SignInStarted => (new WindowState.SigningIn(), [new WindowEffect.GiveAgain()]),
			WindowEvent.NoPi => (new WindowState.WaitingForPi(), []),
			WindowEvent.SignedIn signedIn => signedIn.AlreadyMeasured
				? (Loads(signedIn.Origin), [new WindowEffect.Load(signedIn.OwnerLink)])
				: (new WindowState.Measuring(signedIn.Origin, signedIn.OwnerLink), []),
			WindowEvent.Measured => state is WindowState.Measuring measuring
				? (Loads(measuring.Origin), [new WindowEffect.Load(measuring.OwnerLink)])
				: (state, []),
			WindowEvent.NavigationStarted => (state switch
			{
				// A navigation replacing one under way keeps what the document said meanwhile.
				WindowState.Loading loading => loading with
				{
					Navigation = new NavigationState.UnderWay(
						loading.Navigation is NavigationState.UnderWay { ReadyMeanwhile: true }),
				},
				WindowState.Shown shown => shown with { Navigating = true },
				_ => state,
			}, []),
			WindowEvent.Committed committed => Commit(state, committed.Counts),
			WindowEvent.NavigationEnded { Replaced: true } => (state, []),
			WindowEvent.NavigationEnded => (state switch
			{
				WindowState.Loading { Navigation: NavigationState.UnderWay { ReadyMeanwhile: true } } loading =>
					new WindowState.Shown(loading.Origin, false),
				WindowState.Loading loading => loading with { Navigation = new NavigationState.None() },
				WindowState.Shown shown => shown with { Navigating = false },
				_ => state,
			}, []),
			WindowEvent.Adopted => (state switch
			{
				// What was asked stays asked, also nothing (a `bye`): its `ready` counts whenever it comes.
				WindowState.Loading { Counts: false, Navigation: NavigationState.None } loading =>
					loading with { Counts = true },
				_ => state,
			}, []),
			WindowEvent.Hello => Cover(state, new WindowEffect.Hello()),
			WindowEvent.ForeignHello or WindowEvent.Bye => Cover(state, new WindowEffect.GiveAgain()),
			WindowEvent.Ready ready => (Ready(state, ready.Sequence), []),
			WindowEvent.Said said => state switch
			{
				WindowState.Loading loading => (loading with { Asked = said.Number }, [new WindowEffect.GiveAgain()]),
				// Asked again after a failed script: still shown (no rule covers a page for the app's own `hello`).
				WindowState.Shown => (state, [new WindowEffect.GiveAgain()]),
				_ => (state, []),
			},
			_ => (state, []),
		};

	/// <summary>
	/// Whether the window lost its Pi after a navigation ended, in <paramref name="state"/>, and signs in again: covered
	/// with no navigation under way, and either no document of the Pi is there (the owner link's load failed with no
	/// commit, or WebView2's error page committed: not <see cref="NavigationIds.DocumentAskable"/>; another navigation's
	/// document there is adopted instead, <see cref="Adopts"/>) and the latest navigation failed as if the
	/// Pi were gone (<see cref="NavigationIds.LatestUnreachable"/>), or the document there was cut off before it was
	/// shown (<see cref="NavigationIds.DocumentCutOff"/>), in whichever order its failure and the end of a navigation
	/// away from it came. A navigation that ends in a download commits nothing and leaves the window's
	/// document there, shown or still covered. A load of the document cancelled by a newer navigation (WebView2's
	/// <c>OperationCanceled</c>) cuts nothing off: no sign of a Pi gone, and not measured.
	/// </summary>
	public static bool LostThePi(WindowState state, NavigationIds navigations) =>
		state is WindowState.Loading { Navigation: NavigationState.None } &&
		((navigations.LatestUnreachable && !navigations.DocumentAskable) || navigations.DocumentCutOff);

	/// <summary>
	/// Whether the window adopts the document there (<see cref="WindowEvent.Adopted"/>), in <paramref name="state"/>
	/// after a navigation's end: covered with no navigation under way and the document there not the window's (the
	/// latest navigation ended without a document of its own), the document one of the Pi
	/// (<see cref="NavigationIds.DocumentAskable"/>: committed since the sign-in, by a navigation other than the latest
	/// before the latest ended; one that commits after is the window's at its commit, PageModel). It is the window's
	/// fresh start then: a recovery the document before still had pending goes nowhere (PageModel). Its <c>ready</c> to
	/// the latest <c>hello</c>, before or after, shows it; nothing is asked anew.
	/// </summary>
	public static bool Adopts(WindowState state, NavigationIds navigations) =>
		state is WindowState.Loading { Counts: false, Navigation: NavigationState.None } &&
		navigations.DocumentAskable;

	/// <summary>
	/// Loading the owner link of the Pi at <paramref name="origin"/>: nothing committed yet, its navigation under way.
	/// </summary>
	static WindowState.Loading Loads(Uri origin) => new(origin, false, null, new NavigationState.UnderWay(false));

	/// <summary>
	/// A commit: a new document, covered, the window's if it <paramref name="counts"/>; asked with the app's
	/// <c>hello</c>.
	/// </summary>
	static (WindowState, IReadOnlyList<WindowEffect>) Commit(WindowState state, bool counts)
	{
		// A replaced navigation's document, or an error page: a navigation under way stays under way (the latest, or the
		// error page's own, which ends next), and its end still counts. The latest navigation's own commit ends its wait.
		NavigationState Navigation(bool navigating) =>
			navigating && !counts ? new NavigationState.UnderWay(false) : new NavigationState.None();
		return state switch
		{
			WindowState.Loading loading => (
				new WindowState.Loading(
					loading.Origin, counts, null, Navigation(loading.Navigation is NavigationState.UnderWay)),
				[new WindowEffect.Hello()]),
			WindowState.Shown shown => (
				new WindowState.Loading(shown.Origin, counts, null, Navigation(shown.Navigating)),
				[new WindowEffect.Hello()]),
			// The document of a sign-in given up, or of none yet (an `about:` page): the window is signing in anew or
			// measuring, covered; nothing is asked until the owner link's document commits.
			_ => (state, []),
		};
	}

	/// <summary>
	/// The page covered at a page <c>hello</c> (any version) or a <c>bye</c>: what the window waited for and a
	/// <c>ready</c> kept dropped; then <paramref name="effect"/>. Nothing while no page of the signed-in Pi can be
	/// there (measuring: the owner link has not loaded, and there are no values to answer with).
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
			new WindowState.Loading(shown.Origin, true, null,
				shown.Navigating ? new NavigationState.UnderWay(false) : new NavigationState.None()),
			[effect]),
		_ => (state, []),
	};

	/// <summary>
	/// A ready for the values numbered <paramref name="sequence"/>: if it is the latest <c>hello</c>'s number or a later
	/// one, shows the document there, or keeps it while a navigation away is under way. The document is the window's
	/// from then on, also one another navigation committed while the latest was under way (it answered the latest
	/// <c>hello</c>: no error page, no document gone).
	/// </summary>
	static WindowState Ready(WindowState state, long sequence) => state switch
	{
		WindowState.Loading { Asked: { } asked } loading when sequence >= asked =>
			loading.Navigation is NavigationState.UnderWay
				? loading with { Counts = true, Navigation = new NavigationState.UnderWay(true) }
				: new WindowState.Shown(loading.Origin, false),
		_ => state,
	};
}
