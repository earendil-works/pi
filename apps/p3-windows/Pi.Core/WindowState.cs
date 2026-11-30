// What the window shows, as one explicit state machine (owner, 2026-11-30; the same states, events and debug strings as
// the macOS app's): a pure function from the state and an event to the next state and its effects. The window covers
// the page in every state but `Shown`, and while covered shows the state's debug string, with a progress indicator
// while it loads (`Describe`, `Loads`). The fallback for a Pi that cannot be reached is ERNDL-1185.
//
//   SigningIn      the channel is asked for the Pi and an owner link
//   WaitingForPi   no Pi answered; asked again every second
//   Measuring      signed in, waiting for the window's first safe areas before the owner link loads
//   Loading        the owner link or a later document loads: its document has not committed since the sign-in, has
//                  committed (its messages count, but not before its hello), or said hello in the app's version (its
//                  ready shows it, its controls count); and a navigation away from it may be under way (a ready then
//                  is kept, also when another navigation starts: shown once the navigation ends without a commit,
//                  dropped by a commit or a hello in another version)
//   Shown          the page is on screen; a navigation away from it may be under way
//
// Trust: only a commit of the latest navigation started in this sign-in is trusted, and a navigation another replaced
// is not the one whose end counts (`NavigationIds`). A Pi that went away, or a web view whose process ended, starts
// over at SigningIn: the document it showed is trusted no more.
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
	public sealed record Measuring(Uri Origin, Uri OwnerLink) : WindowState;

	/// <summary>A document of the Pi at <paramref name="Origin"/> loads, covered.</summary>
	public sealed record Loading(Uri Origin, Document Document, NavigationState Navigation) : WindowState;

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

	/// <summary>
	/// Whether the page's controls count: a document that said hello in the app's version, loading or shown.
	/// </summary>
	public bool TakesControls => this is Loading { Document: Document.Greeted } or Shown;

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
		Loading loading => "loading: " + loading.Document switch
		{
			Document.NotCommitted => "not committed",
			Document.Committed => "committed",
			_ => "greeted",
		} + loading.Navigation switch
		{
			NavigationState.UnderWay { ReadyMeanwhile: true } => ", navigating, ready meanwhile",
			NavigationState.UnderWay => ", navigating",
			_ => "",
		},
		Shown { Navigating: true } => "shown, navigating",
		_ => "shown",
	};
}

/// <summary>The loading document, as far as the window trusts it.</summary>
public enum Document
{
	/// <summary>No document committed since the sign-in: the page's messages are ignored.</summary>
	NotCommitted,

	/// <summary>Committed, no hello in the app's version yet.</summary>
	Committed,

	/// <summary>Said hello in the app's version: its ready shows it, its controls count.</summary>
	Greeted,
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
	public sealed record SignedIn(Uri Origin, Uri OwnerLink, bool AlreadyMeasured) : WindowEvent;

	/// <summary>The window has its first safe areas.</summary>
	public sealed record Measured : WindowEvent;

	/// <summary>A navigation of the top-level document started.</summary>
	public sealed record NavigationStarted : WindowEvent;

	/// <summary>
	/// A new document committed; <paramref name="Trusted"/>: by the latest navigation of this sign-in.
	/// </summary>
	public sealed record Committed(bool Trusted) : WindowEvent;

	/// <summary>
	/// A navigation ended without a commit (cancelled, failed); <paramref name="Replaced"/>: a newer one had started.
	/// </summary>
	public sealed record NavigationEnded(bool Replaced) : WindowEvent;

	/// <summary>The page's bridge said hello in <paramref name="Version"/>.</summary>
	public sealed record Hello(int Version) : WindowEvent;

	/// <summary>The page said it is ready: a frame of it is on screen.</summary>
	public sealed record Ready : WindowEvent;
}

/// <summary>What the window does after a transition.</summary>
public abstract record WindowEffect
{
	/// <summary>Load <paramref name="Link"/> (the owner link), once the first values are in place.</summary>
	public sealed record Load(Uri Link) : WindowEffect;

	/// <summary>The page's controls are unknown: the window's caption is the whole titlebar area again.</summary>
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
				// A ready kept stays kept: the document that said it is still there (only a commit or a foreign hello drops
				// it).
				WindowState.Loading loading => loading with
				{
					Navigation = new NavigationState.UnderWay(
						loading.Navigation is NavigationState.UnderWay { ReadyMeanwhile: true }),
				},
				WindowState.Shown shown => shown with { Navigating = true },
				_ => state,
			}, []),
			WindowEvent.Committed committed => state switch
			{
				// A replaced navigation's commit is no trusted document, and the latest navigation is still under way.
				WindowState.Loading or WindowState.Shown when !committed.Trusted => (
					new WindowState.Loading(state.TrustedOrigin!, Document.NotCommitted,
						state is WindowState.Loading { Navigation: NavigationState.UnderWay }
							or WindowState.Shown { Navigating: true }
							? new NavigationState.UnderWay(false)
							: new NavigationState.None()),
					[new WindowEffect.ClearControls()]),
				WindowState.Loading or WindowState.Shown => (
					new WindowState.Loading(state.TrustedOrigin!, Document.Committed, new NavigationState.None()),
					[new WindowEffect.ClearControls()]),
				_ => (state, [new WindowEffect.ClearControls()]),
			},
			WindowEvent.NavigationEnded { Replaced: true } => (state, []),
			WindowEvent.NavigationEnded => (state switch
			{
				WindowState.Loading { Navigation: NavigationState.UnderWay { ReadyMeanwhile: true } } loading =>
					new WindowState.Shown(loading.Origin, false),
				WindowState.Loading loading => loading with { Navigation = new NavigationState.None() },
				WindowState.Shown shown => shown with { Navigating = false },
				_ => state,
			}, []),
			WindowEvent.Hello hello => Greet(state, hello.Version),
			WindowEvent.Ready => (state switch
			{
				WindowState.Loading { Document: Document.Greeted, Navigation: NavigationState.UnderWay } loading =>
					loading with { Navigation = new NavigationState.UnderWay(true) },
				WindowState.Loading { Document: Document.Greeted } loading => new WindowState.Shown(loading.Origin, false),
				_ => state,
			}, []),
			_ => (state, []),
		};

	/// <summary>
	/// Loading the owner link of the Pi at <paramref name="origin"/>: nothing committed yet, its navigation under way.
	/// </summary>
	static WindowState.Loading Loads(Uri origin) =>
		new(origin, Document.NotCommitted, new NavigationState.UnderWay(false));

	/// <summary>The navigation under way, if any, without a ready kept: the document that said it is gone.</summary>
	static NavigationState Forgotten(NavigationState navigation) =>
		navigation is NavigationState.UnderWay ? new NavigationState.UnderWay(false) : navigation;

	/// <summary>
	/// A hello in <paramref name="version"/>: ours greets the loading document; another covers the page, its controls
	/// unknown.
	/// </summary>
	static (WindowState, IReadOnlyList<WindowEffect>) Greet(WindowState state, int version)
	{
		bool ours = version == HostBridge.Version;
		return state switch
		{
			WindowState.Loading { Document: Document.Committed or Document.Greeted } loading => ours
				? (loading with { Document = Document.Greeted }, [])
				: (
					loading with { Document = Document.Committed, Navigation = Forgotten(loading.Navigation) },
					[new WindowEffect.ClearControls()]),
			WindowState.Shown shown when !ours => (
				new WindowState.Loading(shown.Origin, Document.Committed,
					shown.Navigating ? new NavigationState.UnderWay(false) : new NavigationState.None()),
				[new WindowEffect.ClearControls()]),
			_ => (state, []),
		};
	}
}
