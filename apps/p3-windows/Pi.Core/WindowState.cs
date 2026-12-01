// What the window shows, as one explicit state machine (owner, 2026-11-30; the same states, events and debug strings as
// the macOS app's): a pure function from the state and an event to the next state and its effects. The window covers
// the page in every state but `Shown`, and while covered shows the state's debug string, with a progress indicator
// while it loads (`Describe`, `Loads`). The fallback for a Pi that cannot be reached is ERNDL-1185.
//
//   SigningIn      the channel is asked for the Pi and an owner link
//   WaitingForPi   no Pi answered; asked again every second
//   Measuring      signed in, waiting for the window's first safe areas before the owner link loads
//   Loading        the owner link or a later document loads, covered: no document of this sign-in committed, or one
//                  did and its messages count from its number on; and a navigation away from it may be under way
//   Shown          the page is on screen; a navigation away from it may be under way
//
// Which document a page message belongs to is told by number, never by when it came: WebView2 tells of a commit
// (`ContentLoading`) in no order with the page's messages. After a document committed, the app asks it for `ready` with
// `show`: the current values again with a new number (the bridge's `sequence`), which only that document can answer
// with, so a `ready` (in the app's version) or controls with that number or a later one are that document's, and
// anything older counts for nothing (it may be the document before's). The page is shown on such a `ready` with no
// navigation away from it under way. A `ready` during such a navigation is kept, also when another navigation replaces
// it (the page answers a `show` once only): the document is shown once the latest navigation ends without a commit.
// Only a commit or a `hello` in another version drops it. A document a replaced navigation committed has no number;
// when the latest navigation ends without a document of its own, that document stays, and the app asks it again with a
// new `show` (`AskedAgain`), as it asks a document at its commit.
//
// Trust: only a commit of the latest navigation started in this sign-in gives the document a number (an error page's
// none: it is no document of the Pi), and a navigation another replaced is not the one whose end counts
// (`NavigationIds`), except that its failure cuts off the document it committed (`LostThePi`). A Pi that went away, or
// a web view whose process ended, starts over at SigningIn: the document it showed is trusted no more.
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
	/// A document of the Pi at <paramref name="Origin"/> loads, covered. <paramref name="Document"/>: the number its
	/// messages must reach (the values sent again after its commit); none while no document of this sign-in committed
	/// by the latest navigation, and then nothing counts.
	/// </summary>
	public sealed record Loading(Uri Origin, long? Document, NavigationState Navigation) : WindowState;

	/// <summary>
	/// The page of the Pi at <paramref name="Origin"/> is on screen; <paramref name="Document"/>: the number its
	/// messages reach.
	/// </summary>
	public sealed record Shown(Uri Origin, long Document, bool Navigating) : WindowState;

	/// <summary>The Pi whose page the window trusts: none while signing in or waiting for a Pi.</summary>
	public Uri? TrustedOrigin => this switch
	{
		Measuring measuring => measuring.Origin,
		Loading loading => loading.Origin,
		Shown shown => shown.Origin,
		_ => null,
	};

	/// <summary>
	/// Whether the page's controls sampled with the values numbered <paramref name="sequence"/> count: the current
	/// document's only.
	/// </summary>
	public bool TakesControls(long sequence) => this switch
	{
		Loading { Document: { } document } => sequence >= document,
		Shown shown => sequence >= shown.Document,
		_ => false,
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
		Loading loading => "loading: " + (loading.Document is { } document ? $"document {document}" : "no document") +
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

	/// <summary>One is under way; the document there said it is ready meanwhile, or not.</summary>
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
	/// A new document committed. <paramref name="Document"/>: the number of the values sent to it again, if the latest
	/// navigation of this sign-in committed it; none for another navigation's or an error page (nothing of it counts).
	/// </summary>
	public sealed record Committed(long? Document) : WindowEvent;

	/// <summary>
	/// A navigation ended: without a commit (cancelled, failed, a download), or after one (for the latest navigation's
	/// own document that changes nothing); <paramref name="Replaced"/>: a newer one had started.
	/// </summary>
	public sealed record NavigationEnded(bool Replaced) : WindowEvent;

	/// <summary>
	/// The latest navigation ended without a document of its own, and the document a replaced navigation committed
	/// there was asked for <c>ready</c> again: <paramref name="Document"/>, the number of the values sent to it.
	/// </summary>
	public sealed record AskedAgain(long Document) : WindowEvent;

	/// <summary>The page's bridge said hello in <paramref name="Version"/>.</summary>
	public sealed record Hello(long Version) : WindowEvent;

	/// <summary>
	/// The page said the values numbered <paramref name="Sequence"/> are on screen, in the app's version
	/// (<see cref="PageMessage.Parse"/> takes no other).
	/// </summary>
	public sealed record Ready(long Sequence) : WindowEvent;
}

/// <summary>What the window does after a transition.</summary>
public abstract record WindowEffect
{
	/// <summary>Load <paramref name="Link"/> (the owner link), once the first values are in place.</summary>
	public sealed record Load(Uri Link) : WindowEffect
	{
		/// <summary>Without the owner link, which signs a browser in: kept out of logs.</summary>
		public override string ToString() => "Load";
	}

	/// <summary>
	/// The page's controls are unknown (they were another document's, or another version's): the window's caption is
	/// the whole titlebar area again.
	/// </summary>
	public sealed record ClearControls : WindowEffect;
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
			WindowEvent.SignInStarted => (new WindowState.SigningIn(), [new WindowEffect.ClearControls()]),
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
			WindowEvent.Committed committed => Commit(state, committed.Document),
			WindowEvent.NavigationEnded { Replaced: true } => (state, []),
			WindowEvent.NavigationEnded => (state switch
			{
				// A ready is kept only for a document with a number: it counts for nothing else.
				WindowState.Loading
				{
					Document: { } document, Navigation: NavigationState.UnderWay { ReadyMeanwhile: true },
				} loading => new WindowState.Shown(loading.Origin, document, false),
				WindowState.Loading loading => loading with { Navigation = new NavigationState.None() },
				WindowState.Shown shown => shown with { Navigating = false },
				_ => state,
			}, []),
			WindowEvent.AskedAgain asked => (state switch
			{
				WindowState.Loading { Document: null, Navigation: NavigationState.None } loading =>
					loading with { Document = asked.Document },
				_ => state,
			}, []),
			WindowEvent.Hello hello => Greet(state, hello.Version),
			WindowEvent.Ready ready => (Ready(state, ready.Sequence), []),
			_ => (state, []),
		};

	/// <summary>
	/// Whether the window lost its Pi after a navigation ended, in <paramref name="state"/>, and signs in again: covered
	/// with no navigation under way, and either no document has a number (the owner link's load failed, WebView2's error
	/// page committed, or a replaced navigation's document is there) and the latest navigation failed as if the Pi were
	/// gone (<see cref="NavigationIds.LatestUnreachable"/>), or the document there was cut off before it was shown
	/// (<see cref="NavigationIds.DocumentCutOff"/>), in whichever order its failure and the end of a navigation away
	/// from it came. A navigation that ends in a download commits nothing and leaves a numbered document there, shown or
	/// still covered. A load of the document cancelled by a newer navigation (WebView2's <c>OperationCanceled</c>) cuts
	/// nothing off: no sign of a Pi gone, and not measured.
	/// </summary>
	public static bool LostThePi(WindowState state, NavigationIds navigations) =>
		state is WindowState.Loading { Navigation: NavigationState.None } loading &&
		((navigations.LatestUnreachable && loading.Document is null) || navigations.DocumentCutOff);

	/// <summary>
	/// Whether the window asks the document there for <c>ready</c> again, in <paramref name="state"/> after a commit or
	/// a navigation's end: covered with no navigation under way and no document numbered (the latest navigation ended
	/// without a document of its own), the document there one that can be asked
	/// (<see cref="NavigationIds.DocumentAskable"/>: a replaced navigation of this sign-in committed it, before the
	/// latest ended or after). Else nothing would ever show it.
	/// </summary>
	public static bool AsksAgain(WindowState state, NavigationIds navigations) =>
		state is WindowState.Loading { Document: null, Navigation: NavigationState.None } &&
		navigations.DocumentAskable;

	/// <summary>
	/// Loading the owner link of the Pi at <paramref name="origin"/>: nothing committed yet, its navigation under way.
	/// </summary>
	static WindowState.Loading Loads(Uri origin) => new(origin, null, new NavigationState.UnderWay(false));

	/// <summary>
	/// A commit: a new document, covered, numbered <paramref name="document"/> (none: another navigation's or an error
	/// page); its controls unknown.
	/// </summary>
	static (WindowState, IReadOnlyList<WindowEffect>) Commit(WindowState state, long? document) => state switch
	{
		// A replaced navigation's document, or an error page: a navigation under way stays under way (the latest, or the
		// error page's own, which ends next), and its end still counts.
		WindowState.Loading loading when document is null => (
			new WindowState.Loading(loading.Origin, null,
				loading.Navigation is NavigationState.UnderWay
					? new NavigationState.UnderWay(false)
					: new NavigationState.None()),
			[new WindowEffect.ClearControls()]),
		WindowState.Shown shown when document is null => (
			new WindowState.Loading(shown.Origin, null,
				shown.Navigating ? new NavigationState.UnderWay(false) : new NavigationState.None()),
			[new WindowEffect.ClearControls()]),
		WindowState.Loading loading => (
			new WindowState.Loading(loading.Origin, document, new NavigationState.None()),
			[new WindowEffect.ClearControls()]),
		WindowState.Shown shown => (
			new WindowState.Loading(shown.Origin, document, new NavigationState.None()),
			[new WindowEffect.ClearControls()]),
		// The document of a sign-in given up, or of none yet (an `about:` page): the window is signing in anew.
		_ => (state, [new WindowEffect.ClearControls()]),
	};

	/// <summary>
	/// A hello in <paramref name="version"/>: the app's changes nothing; another covers the page, its controls unknown,
	/// and drops a ready kept.
	/// </summary>
	static (WindowState, IReadOnlyList<WindowEffect>) Greet(WindowState state, long version) => state switch
	{
		_ when version == HostBridge.Version => (state, []),
		// A bridge of another version (an apply of the plugin brought it): its page is covered, its controls unknown.
		WindowState.Shown shown => (
			new WindowState.Loading(shown.Origin, shown.Document,
				shown.Navigating ? new NavigationState.UnderWay(false) : new NavigationState.None()),
			[new WindowEffect.ClearControls()]),
		WindowState.Loading loading => (
			loading with
			{
				Navigation = loading.Navigation is NavigationState.UnderWay
					? new NavigationState.UnderWay(false)
					: loading.Navigation,
			},
			[new WindowEffect.ClearControls()]),
		_ => (state, []),
	};

	/// <summary>
	/// A ready for the values numbered <paramref name="sequence"/>: shows the loading document if it is that document's
	/// number or a later one, or keeps it while a navigation away is under way.
	/// </summary>
	static WindowState Ready(WindowState state, long sequence) => state switch
	{
		WindowState.Loading { Document: { } document } loading when sequence >= document =>
			loading.Navigation is NavigationState.UnderWay
				? loading with { Navigation = new NavigationState.UnderWay(true) }
				: new WindowState.Shown(loading.Origin, document, false),
		_ => state,
	};
}
