// What the window shows, as one explicit state machine (owner, 2026-11-30 and 2026-12-04): a pure function from the
// window as it is (`WindowMachine`: its state and the three fields recovery reads) and an event to the next and its
// effects. The table is ERNDL-1474's "The window's states (macOS and Windows apps)" with ERNDL-1185's "Recovery" rows,
// shared with the macOS app: the same states, events, effects and debug strings. Both run as
// `apps/roam/plugins/host-bridge/spec/reference-window.ts`, whose traces (`conformance.json`, `windowTraces`)
// this table passes (ConformanceTests; the app's `Said` only where the bridge speaks, as the model does). The window's
// model (PageModel) feeds it what happens (WebView2's navigations, processes and scripts, the channel, the sign-in's
// scripts, the page's bridge, the person's Reload, Sign in and Show anyway) and runs the effects it returns; how it
// derives the events from WebView2's is written there. The window covers the page in every state but `Shown`, and while
// covered shows the state's debug string, with a progress indicator while it is on its way to the page (`Describe`,
// `Loads`), signed out that it is signed out of Pi with Sign in, and the fallback's words with Reload and Show anyway
// (`Trouble`, `OffersShowAnyway`).
//
//   Connecting     the channel is asked for the Pi's origin
//   WaitingForPi   no Pi answered, or the Pi could not be reached: asked again after a second
//   Opening        the Pi's `/_pi-roam/signed-in` loads, a document of the Pi's origin the sign-in's scripts run in
//   Checking       a script there checks the sign-in the web view keeps (`localStorage["pi.sign-in"]`)
//   Redeeming      none kept, or refused: a script there redeems an owner link the channel gave, and keeps the sign-in
//   SignedOut      the page said it holds no sign-in (`signedOut`): covered, with Sign in
//   Measuring      signed in, waiting for the window's first safe areas before the route loads
//   Loading        a document of the Pi loads or is there, covered; a navigation away from it may be under way
//   Shown          the page is on screen; a navigation away from it may be under way
//   Fallback       what happened, with Reload, and Show anyway where a document of the Pi is there
//
// Signing in follows Pi Roam (owner, 2026-12-04): the web view keeps one sign-in per Pi in its origin's storage, as a
// browser does, and reuses it while `/_pi-roam/signed-in` accepts it; it redeems an owner link only when none is kept
// or the kept one is refused, then loads the window's last known route (`Route`; the Pi's root when there is none). One
// sign-in at a time: a `SignInStarted` while one is under way changes nothing. The app has one window, so no other
// window of the Pi redeems a link meanwhile (the macOS app's windows take turns).
//
// Recovery (ERNDL-1185, owner 2026-12-04) beside the state, in three fields: `Recovered`, set by an automatic recovery
// and cleared when a page is shown or the person reloads or signs in, so a failure that finds it set goes to the
// fallback (one recovery between two pages shown); `Route`, the last known route; and `WebViewGone` (this app's). The
// page's process ended reloads it in place (never a sign-in); WebView2's browser process gone makes a new web view
// (`Recreate`) at once when it recovers a page (which loads the route) or a sign-in under way (which signs in again),
// and anywhere else only when the window needs one: the person's Reload or Sign in, the load once measured
// (`WebViewGone`); the Pi lost waits a second and signs in with the kept sign-in, as does a sign-in step that could not
// reach the Pi; a sign-in refused twice, a second failure and a covered page whose fresh `hello` failed too go to the
// fallback; under it the page goes on (its navigation, retry and document follow its events as in `Loading`), for Show
// anyway. Waiting for the Pi's channel is no recovery: it spends nothing. No timer decides an outcome: the 8 s one
// (`Slow`) only offers Reload and Show anyway over a page that has not said `ready`. The app never ends for a page's
// failure.
//
// The cover follows the bridge's rules (ERNDL-1474, section 4, "The host"; the shared traces in `conformance.json` run
// against this machine and the bridge's numbers):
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
//   version, at a sign-in's start, at each recovery from a page and at the fallback a crash, the browser's end or a
//   lost Pi reaches from a page (`WindowEffect.GiveAgain`), its answers before forgotten.
// - A script the app sent that failed (`ScriptFailed`, D1): aborted by a navigation, the `hello` at its end or the
//   commit's carries what it carried; else the app says one fresh `hello`, and that one failing too leaves a shown page
//   shown, asking no more until a commit or a later `hello` that ran (`Delivered`), and gives a covered one the
//   fallback.
// - Show anyway shows the page without the bridge (ERNDL-1474, section 5): the app says nothing to it until its next
//   `hello` or a commit (`SpeaksBridge`), also once it is covered again; the latest `hello` still on its way then can
//   no longer fail (PageModel).
// - A page with no sign-in says so (the bridge's `signedOut`, capability `signIn`, ERNDL-1474, section 6) after each
//   `hello` the app sends, before its `ready`, numbered as that `hello`. Told by number, as `ready`: one counts only
//   with the number of the latest `hello` the app said to the document there or a newer one (`LatestHello`, kept until
//   the page leaves: a `bye`, a `hello` in another version, a commit, a crash, the browser's end, a sign-in), also
//   after its `ready`. Shown, or loading a document of the Pi that is there, the window goes to `SignedOut`, which
//   nothing but a sign-in leaves (the `ready` that follows keeps the cover). Until a document of the Pi committed, one
//   counts for nothing (a crashed or replaced document's, or the new one's before its commit): the commit sends another
//   `hello`, which a page with no sign-in answers with `signedOut` again. One heard during a navigation away belongs to
//   the document that said it and waits for the navigation's end, as a `ready` meanwhile does (`SignedOutMeanwhile`): a
//   commit drops it, a settled end without one applies it, also under a fallback with a document of the Pi there (Sign
//   in, not Show anyway); Show anyway keeps it, and a crash, the browser's end, a sign-in, a refused load of the app's
//   or a fallback with no document drop it. The base runs the bridge's signed-out script in every page whose head
//   reads no sign-in, and reloads a page whose sign-in the server refuses into such a document.
//
// Trust. A document of the Pi is one on its origin, no error page and no `about:` page (`Document`); in `Loading` one
// committed since the load, whichever navigation committed it: answering the latest `hello`, it is shown, or kept while
// a navigation away is under way. A commit while signing in counts for nothing (the document before the sign-in),
// except in `Opening`, whose commit is the sign-in's document; while measuring, a document of the Pi that commits is
// owed the app's `hello`. The bridge speaks with the Pi only once signed in (`TrustedOrigin`); the navigation decider
// follows the state's `Pi` (PageNavigation). The Pi is lost when the latest navigation failed as if it were gone with
// no document of the Pi there (the route's load failed, an error page), once no navigation may still commit, or when
// the document there was cut off by its navigation's failure before it was shown (`CutOff`, `LostThePi`).
namespace Pi.Core;

/// <summary>
/// The window as its table runs: <paramref name="State"/>, what it shows; <paramref name="Recovered"/>, an automatic
/// recovery since the last page shown, so a failure that finds it set goes to the fallback; <paramref name="Route"/>,
/// the last known route (path, query and fragment of the Pi's page, never one under <c>/_pi-roam/</c> or <c>/_p4/</c>).
/// </summary>
public sealed record WindowMachine(WindowState State, bool Recovered, string? Route)
{
	/// <summary>
	/// The number of the latest <c>hello</c> the app said to the document there, until the page leaves (a <c>bye</c>, a
	/// <c>hello</c> in another version, a commit, a crash, the browser's end, a sign-in): a <c>signedOut</c> counts with
	/// it or a newer one (ERNDL-1474, section 6), also after its <c>ready</c> and over a page shown anyway; the number
	/// is kept under the fallback, where a <c>signedOut</c> changes nothing. A window made in a state starts with the
	/// number that state asked.
	/// </summary>
	public long? LatestHello { get; init; } = State switch
	{
		WindowState.Loading loading => loading.Asked,
		WindowState.Shown shown => shown.Asked,
		_ => null,
	};

	/// <summary>
	/// A window just opened: connecting, its <c>Ask</c> under way, its route a restored window's or none.
	/// </summary>
	public static WindowMachine Opened(string? route = null) => new(new WindowState.Connecting(), false, Known(route));

	/// <summary>
	/// WebView2's browser process ended and no new web view was made yet: one is made when the window needs one (the
	/// person's Sign in or Reload, the load once measured), never at once, so a browser that ends at each start waits
	/// for the person instead of being made anew without end.
	/// </summary>
	public bool WebViewGone { get; init; }

	/// <summary>The window after <paramref name="event"/>, and what the window's model does for it.</summary>
	public (WindowMachine Next, IReadOnlyList<WindowEffect> Effects) Take(WindowEvent @event)
	{
		var (next, effects) = Transition(@event);
		next = next with { LatestHello = LatestHelloAfter(@event, next.State) };
		// The 8 s timer runs while the window stays in `Loading`: a new document there keeps what it found.
		if (next.State is WindowState.Loading { Slow: false } loading && State is WindowState.Loading { Slow: true })
			next = next with { State = loading with { Slow = true } };
		if (next.State is WindowState.Shown) next = next with { Recovered = false };
		return (next, effects);
	}

	/// <summary>
	/// <see cref="LatestHello"/> after <paramref name="event"/>, which leaves the window in <paramref name="state"/>: a
	/// <c>hello</c> said to a page sets it (a retry's under the fallback too), the page leaving clears it (also the
	/// browser's end, this app's own: the next web view's bridge numbers anew), and it is kept only while a page may be
	/// there.
	/// </summary>
	long? LatestHelloAfter(WindowEvent @event, WindowState state) => (@event, state) switch
	{
		(WindowEvent.Said said, WindowState.Loading or WindowState.Shown or WindowState.Fallback) => said.Number,
		(WindowEvent.Bye or WindowEvent.ForeignHello or WindowEvent.Committed or WindowEvent.Crashed
			or WindowEvent.BrowserGone, _) => null,
		(_, WindowState.Loading or WindowState.Shown or WindowState.Fallback) => LatestHello,
		_ => null,
	};

	(WindowMachine, IReadOnlyList<WindowEffect>) Transition(WindowEvent @event) => @event switch
	{
		// One sign-in at a time: a sign-in under way goes on.
		WindowEvent.SignInStarted started => State.SigningIn ? Unchanged : SignIn(started.Route),
		WindowEvent.Connected or WindowEvent.NoPi or WindowEvent.Waited or WindowEvent.Checked
			or WindowEvent.Redeemed => SigningIn(@event),
		// Told by number, as `ready`: one answering an older `hello` is a document before's.
		WindowEvent.SignedOut signedOut => LatestHello is { } latest && signedOut.Sequence >= latest
			? SignedOut()
			: Unchanged,
		WindowEvent.Measured => State is WindowState.Measuring measuring
			? MeasuredAt(measuring)
			: Unchanged,
		WindowEvent.LoadRefused => LoadRefused(),
		WindowEvent.NavigationStarted => To(State.NavigationStarted()),
		WindowEvent.Committed committed => Committed(committed.Document, committed.Settled),
		WindowEvent.NavigationEnded ended => SignedOutAtEnd(NavigationEnded(ended.Settled), ended.Settled),
		// Shown, it said ready: a failure of its navigation cuts nothing off (NavigationIds.DocumentShown). Also with no
		// document of the Pi (unlike the macOS app's row, which takes it only with one): an error page whose own
		// navigation failed after a newer one started is lost once that one ends without a document.
		WindowEvent.CutOff => State is WindowState.Loading loading ? To(loading with { CutOff = true }) : Unchanged,
		// The fallback's document is gone: no Show anyway over it.
		WindowEvent.Crashed => State is WindowState.Fallback fallback
			? To(fallback with { Document = false, SignedOutMeanwhile = false })
			: Crashed(),
		// Measuring, as the shared row: the route the load after `Measured` uses stays the one known.
		WindowEvent.BrowserGone gone => (State is WindowState.Measuring ? this : this with
		{
			Route = Learned(gone.Route),
		}).BrowserGone(),
		WindowEvent.Lost lost => State is WindowState.Loading or WindowState.Shown
			? (this with { Route = Learned(lost.Route) }).Unreachable([new WindowEffect.GiveAgain()])
			: Unchanged,
		WindowEvent.Hello => State is WindowState.Measuring measuring
			? To(measuring with { HelloOwed = true })
			: Covered(asking: true),
		WindowEvent.ForeignHello or WindowEvent.Bye => State is WindowState.Measuring measuring
			? To(measuring with { HelloOwed = false })
			: Covered(asking: false),
		WindowEvent.Ready ready => To(State.Ready(ready.Sequence)),
		WindowEvent.Said said => State switch
		{
			WindowState.Loading loading => (this with { State = loading with { Asked = said.Number } }, GiveAgain),
			// A fresh `hello` on a shown page (a failed script's): its answers about the pointer count with its values.
			WindowState.Shown shown => (this with { State = shown with { Asked = said.Number } }, GiveAgain),
			_ => Unchanged,
		},
		// The latest `hello` ran or can no longer fail: the retry it was, or one whose own `hello` failed before, ends.
		WindowEvent.Delivered => To(State.WithRetry(Retry.Asking, Retry.Clear)),
		WindowEvent.ScriptFailed => ScriptFailed(),
		WindowEvent.Slow => State is WindowState.Loading loading ? To(loading with { Slow = true }) : Unchanged,
		WindowEvent.ShowAnyway => ShowAnyway(),
		_ => Unchanged,
	};

	static readonly IReadOnlyList<WindowEffect> GiveAgain = [new WindowEffect.GiveAgain()];

	(WindowMachine, IReadOnlyList<WindowEffect>) Unchanged => (this, []);

	(WindowMachine, IReadOnlyList<WindowEffect>) To(WindowState state) => (this with { State = state }, []);

	/// <summary>The person's Reload or Sign in: a sign-in with the kept sign-in first, then the route.</summary>
	(WindowMachine, IReadOnlyList<WindowEffect>) SignIn(string? route)
	{
		var (next, webView) = (this with
		{
			State = new WindowState.Connecting(),
			Recovered = false,
			Route = Learned(route),
		}).WithWebView();
		return (next, [new WindowEffect.GiveAgain(), .. webView, new WindowEffect.Ask()]);
	}

	/// <summary>
	/// Measured at last: the route loads, in a new web view first if the last one's browser ended, and the hello owed
	/// is said.
	/// </summary>
	(WindowMachine, IReadOnlyList<WindowEffect>) MeasuredAt(WindowState.Measuring measuring)
	{
		var (next, webView) = WithWebView();
		var (loading, effects) = next.Load(measuring.Origin, measuring.HelloOwed ? [new WindowEffect.Hello()] : []);
		return (loading, [.. webView, .. effects]);
	}

	/// <summary>
	/// A new web view first when the last one's browser ended (<see cref="WebViewGone"/>): its effect.
	/// </summary>
	(WindowMachine, IReadOnlyList<WindowEffect>) WithWebView() =>
		WebViewGone ? (this with { WebViewGone = false }, [new WindowEffect.Recreate()]) : (this, []);

	/// <summary>The sign-in's steps: each result moves only the state that asked for it.</summary>
	(WindowMachine, IReadOnlyList<WindowEffect>) SigningIn(WindowEvent @event) => (State, @event) switch
	{
		(WindowState.Connecting, WindowEvent.Connected connected) => (
			this with { State = new WindowState.Opening(connected.Origin, false) },
			[new WindowEffect.Open(connected.Origin)]),
		// Waiting for the Pi's channel is not a recovery: it spends nothing and sets nothing.
		(WindowState.Connecting, WindowEvent.NoPi) => (
			this with { State = new WindowState.WaitingForPi() }, [new WindowEffect.Wait()]),
		(WindowState.WaitingForPi, WindowEvent.Waited) => (
			this with { State = new WindowState.Connecting() }, [new WindowEffect.Ask()]),
		(WindowState.Checking checking, WindowEvent.Checked check) => check.Result switch
		{
			SignInCheck.Valid => SignedIn(checking.Origin, check.AlreadyMeasured),
			SignInCheck.None or SignInCheck.Refused => Redeem(checking.Origin, refusedOnce: false),
			_ => Unreachable([]),
		},
		(WindowState.Redeeming redeeming, WindowEvent.Redeemed redeemed) => redeemed.Result switch
		{
			Redemption.Kept => SignedIn(redeeming.Origin, redeemed.AlreadyMeasured),
			// The link was used up before the app redeemed it (someone asked for another): a fresh one once more.
			Redemption.Refused when !redeeming.RefusedOnce => Redeem(redeeming.Origin, refusedOnce: true),
			Redemption.Refused => Fallback(FallbackReason.SignInRefused, document: false, []),
			_ => Unreachable([]),
		},
		_ => Unchanged,
	};

	(WindowMachine, IReadOnlyList<WindowEffect>) Redeem(Uri origin, bool refusedOnce) => (
		this with { State = new WindowState.Redeeming(origin, refusedOnce) }, [new WindowEffect.Redeem(origin)]);

	/// <summary>
	/// Signed in to <paramref name="origin"/>: the route loads now if the window is measured, else once it is.
	/// </summary>
	(WindowMachine, IReadOnlyList<WindowEffect>) SignedIn(Uri origin, bool measured) => measured
		? Load(origin, [])
		: To(new WindowState.Measuring(origin, false));

	/// <summary>
	/// The last known route's load (the owner's amendment: the root only when there is none): its navigation under way,
	/// no document of the Pi committed since; then <paramref name="after"/>.
	/// </summary>
	(WindowMachine, IReadOnlyList<WindowEffect>) Load(Uri origin, IReadOnlyList<WindowEffect> after) => (
		this with { State = Reloading(origin) }, [new WindowEffect.Load(origin, Route ?? "/"), .. after]);

	/// <summary>
	/// The page of <paramref name="origin"/> loading anew: nothing committed yet, its navigation under way.
	/// </summary>
	static WindowState.Loading Reloading(Uri origin) => new(origin, false, new NavigationState.UnderWay(false));

	/// <summary>
	/// WebView2 refused a load at once (this app's platform event): the sign-in's document, as a load that brought no
	/// document; the route's, no navigation under way (PageModel finds the Pi lost then).
	/// </summary>
	(WindowMachine, IReadOnlyList<WindowEffect>) LoadRefused() => State switch
	{
		WindowState.Opening => Unreachable([]),
		// The app's own load (none of the page's navigations): no signedOut is kept across it.
		WindowState.Loading loading => To(
			loading with { Navigation = new NavigationState.None(), SignedOutMeanwhile = false }),
		_ => Unchanged,
	};

	/// <summary>
	/// The Pi could not be reached: after <paramref name="before"/>, wait for it and sign in again once, else the
	/// fallback (Show anyway only over the Pi's page: a sign-in's document is the app's own step).
	/// </summary>
	(WindowMachine, IReadOnlyList<WindowEffect>) Unreachable(IReadOnlyList<WindowEffect> before)
	{
		bool page = State is WindowState.Shown or WindowState.Loading { Document: true };
		if (Recovered) return Fallback(FallbackReason.Unreachable, page, before);
		return (this with { State = new WindowState.WaitingForPi(), Recovered = true },
			[.. before, new WindowEffect.Wait()]);
	}

	/// <summary>The page's process ended: reloaded in place once, with the sign-in and the route kept.</summary>
	(WindowMachine, IReadOnlyList<WindowEffect>) Crashed()
	{
		if (State is not (WindowState.Loading or WindowState.Shown)) return Unchanged;
		if (Recovered) return Fallback(FallbackReason.Crashed, document: false, GiveAgain);
		var origin = State.Pi!;
		return (this with { State = Reloading(origin), Recovered = true },
			[new WindowEffect.GiveAgain(), new WindowEffect.Reload(origin, Route ?? "/")]);
	}

	/// <summary>
	/// WebView2's browser process ended: recovering a page or a sign-in under way, a new web view at once
	/// (<c>Recreate</c>), once, with what it needs; anywhere else the web view is noted gone, and the next need makes
	/// one (<see cref="WebViewGone"/>).
	/// </summary>
	(WindowMachine, IReadOnlyList<WindowEffect>) BrowserGone()
	{
		// The page's route is learned where the event is taken (`Transition`), but while measuring.
		var recreate = new WindowEffect.Recreate();
		switch (State)
		{
			case { SigningIn: true }:
				if (Recovered) return Gone(Fallback(FallbackReason.Crashed, document: false, []));
				return (this with { State = new WindowState.Connecting(), Recovered = true },
					[recreate, new WindowEffect.Ask()]);
			case WindowState.Loading or WindowState.Shown:
				if (Recovered)
					return Gone(Fallback(FallbackReason.Crashed, document: false, [new WindowEffect.GiveAgain()]));
				var origin = State.Pi!;
				return (this with { State = Reloading(origin), Recovered = true },
					[new WindowEffect.GiveAgain(), recreate, new WindowEffect.Load(origin, Route ?? "/")]);
			// No document is there any more: no Show anyway (its navigation and retry, kept as the shared row has them,
			// matter no more: nothing loads before Reload).
			case WindowState.Fallback fallback:
				return Gone((this with { State = fallback with { Document = false, SignedOutMeanwhile = false } }, []));
			// Measuring, nothing is loaded yet (the load once measured makes the new web view), and a hello owed to a
			// document of the dead web view goes with it.
			case WindowState.Measuring measuring:
				return Gone((this with { State = measuring with { HelloOwed = false } }, []));
			// Signed out, the person's Sign in makes it.
			default:
				return Gone((this, []));
		}
	}

	/// <summary><paramref name="taken"/>, the web view noted gone (<see cref="WebViewGone"/>).</summary>
	static (WindowMachine, IReadOnlyList<WindowEffect>) Gone(
		(WindowMachine Machine, IReadOnlyList<WindowEffect> Effects) taken) =>
		(taken.Machine with { WebViewGone = true }, taken.Effects);

	/// <summary>
	/// The fallback for <paramref name="reason"/> after <paramref name="effects"/>, <paramref name="document"/>: a
	/// document of the Pi is there; from the page, its navigation under way and its retry kept for Show anyway (none
	/// from a sign-in step). No origin from connecting or waiting for a Pi: the state names none.
	/// </summary>
	(WindowMachine, IReadOnlyList<WindowEffect>) Fallback(
		FallbackReason reason, bool document, IReadOnlyList<WindowEffect> effects)
	{
		var fallback = new WindowState.Fallback(State.Pi, reason, document);
		// A signedOut said meanwhile stays only with its document: none there (a crash or the browser's end ended it),
		// and it goes.
		fallback = State switch
		{
			WindowState.Loading loading => fallback with
			{
				Navigating = loading.Navigation is NavigationState.UnderWay,
				Retry = loading.Retry,
				SignedOutMeanwhile = loading.SignedOutMeanwhile && document,
			},
			WindowState.Shown shown => fallback with
			{
				Navigating = shown.Navigating,
				Retry = shown.Retry,
				SignedOutMeanwhile = shown.SignedOutMeanwhile && document,
			},
			_ => fallback,
		};
		return (this with { State = fallback }, effects);
	}

	(WindowMachine, IReadOnlyList<WindowEffect>) Committed(bool document, bool settled) => State switch
	{
		WindowState.Opening opening => To(opening with { Document = document }),
		// A document of the Pi in the web view before the window was measured: it is owed the app's `hello` once the
		// app has values; nothing of it counts before the route commits.
		WindowState.Measuring measuring when document => To(measuring with { HelloOwed = true }),
		WindowState.Loading loading => Commit(
			loading.Origin, document, loading.Navigation is NavigationState.UnderWay && !settled),
		WindowState.Shown shown => Commit(shown.Origin, document, shown.Navigating && !settled),
		// Show anyway only over the document there now (an `about:` page or an error page after it); as any commit, it
		// settles the navigation unless another may still commit, and clears the retry.
		WindowState.Fallback fallback => To(fallback with
		{
			Document = document,
			Navigating = fallback.Navigating && !settled,
			Retry = Retry.Clear,
			SignedOutMeanwhile = false,
		}),
		// The document before the sign-in, or one of a sign-in given up: it counts for nothing.
		_ => Unchanged,
	};

	/// <summary>
	/// A new document, covered and asked with the app's <c>hello</c>, which carries what a failed script carried; a
	/// navigation that may still commit (the latest after a replaced one's document, or a replaced one after the
	/// latest's) stays under way: its commit or end decides.
	/// </summary>
	(WindowMachine, IReadOnlyList<WindowEffect>) Commit(Uri origin, bool document, bool navigating) => (
		this with
		{
			State = new WindowState.Loading(
				origin, document, navigating ? new NavigationState.UnderWay(false) : new NavigationState.None()),
		},
		[new WindowEffect.Hello()]);

	(WindowMachine, IReadOnlyList<WindowEffect>) NavigationEnded(bool settled)
	{
		switch (State)
		{
			case WindowState.Opening opening:
				if (!settled) return Unchanged;
				if (!opening.Document) return Unreachable([]);
				return (this with { State = new WindowState.Checking(opening.Origin) },
					[new WindowEffect.Check(opening.Origin)]);
			// Not settled: another navigation may still commit (one whose start went unseen), so one is under way.
			case WindowState.Loading when !settled:
				return To(State.NavigationStarted());
			case WindowState.Loading { Navigation: NavigationState.UnderWay { ReadyMeanwhile: true }, Asked: { } asked }
				loading:
				return (this with { State = new WindowState.Shown(loading.Origin, asked) { Retry = loading.Retry } })
					.OwedHello();
			case WindowState.Loading loading:
				return (this with { State = loading with { Navigation = new NavigationState.None() } }).OwedHello();
			case WindowState.Shown shown:
				var ended = this with { State = shown with { Navigating = !settled } };
				return settled ? ended.OwedHello() : (ended, []);
			// Followed under the cover for Show anyway, as on a page.
			case WindowState.Fallback fallback:
				var followed = this with { State = fallback with { Navigating = !settled } };
				return settled ? followed.OwedHello() : (followed, []);
			default:
				return Unchanged;
		}
	}

	/// <summary>
	/// The page's <c>signedOut</c>, only while a document of the Pi is there (one a crash or the app's own load
	/// replaced, nothing committed since, counts for nothing, and the new document's commit asks again); during a
	/// navigation away it waits for its end (<see cref="WindowState.Loading.SignedOutMeanwhile"/>).
	/// </summary>
	(WindowMachine, IReadOnlyList<WindowEffect>) SignedOut() => State switch
	{
		WindowState.Shown { Navigating: true } shown => To(shown with { SignedOutMeanwhile = true }),
		WindowState.Loading { Document: true, Navigation: NavigationState.UnderWay } loading =>
			To(loading with { SignedOutMeanwhile = true }),
		WindowState.Shown or WindowState.Loading { Document: true } => To(new WindowState.SignedOut(State.Pi!)),
		_ => Unchanged,
	};

	/// <summary>
	/// After a navigation's end (<paramref name="ended"/>): a <c>signedOut</c> kept meanwhile applies once it settled
	/// with no commit since (a commit drops it), on the page or under the fallback, the end's own effects kept.
	/// </summary>
	(WindowMachine, IReadOnlyList<WindowEffect>) SignedOutAtEnd(
		(WindowMachine Machine, IReadOnlyList<WindowEffect> Effects) ended, bool settled) =>
		settled && State is WindowState.Loading { SignedOutMeanwhile: true }
			or WindowState.Shown { SignedOutMeanwhile: true } or WindowState.Fallback { SignedOutMeanwhile: true }
			? (ended.Machine with { State = new WindowState.SignedOut(State.Pi!) }, ended.Effects)
			: ended;

	/// <summary>A failed script's <c>hello</c> owed until no navigation is under way: asked now.</summary>
	(WindowMachine, IReadOnlyList<WindowEffect>) OwedHello() => State.PageRetry == Retry.Owed
		? (this with { State = State.WithRetry(Retry.Owed, Retry.Asking) }, [new WindowEffect.Hello()])
		: Unchanged;

	/// <summary>
	/// A failed script (D1): aborted by a navigation, owed to its end; else one fresh <c>hello</c>. That one failing
	/// too leaves a shown page shown and asking, asking nothing more (the pointer's scripts after every <c>hello</c>
	/// would fail and ask again without end) until a commit or a later <c>hello</c> that ran; a covered page gets the
	/// fallback, its retry ended; under the fallback already, the retry ends as a covered page's would.
	/// </summary>
	(WindowMachine, IReadOnlyList<WindowEffect>) ScriptFailed()
	{
		if (State.PageRetry is not { } retry) return Unchanged;
		if (State.NavigationUnderWay) return To(State.WithRetry(retry, Retry.Owed));
		if (retry != Retry.Asking)
			return (this with { State = State.WithRetry(retry, Retry.Asking) }, [new WindowEffect.Hello()]);
		return State switch
		{
			WindowState.Shown => Unchanged,
			WindowState.Loading loading => (this with { State = loading with { Retry = Retry.Clear } })
				.Fallback(FallbackReason.NotReady, loading.Document, []),
			_ => To(State.WithRetry(Retry.Asking, Retry.Clear)),
		};
	}

	/// <summary>
	/// The person's Show anyway, over a document of the Pi: shown without the bridge until its next <c>hello</c> or a
	/// commit (ERNDL-1474, section 5), a navigation under way and a retry still so.
	/// </summary>
	(WindowMachine, IReadOnlyList<WindowEffect>) ShowAnyway() => State switch
	{
		WindowState.Loading { Slow: true, Document: true } loading => To(
			new WindowState.Shown(loading.Origin, null)
			{
				Navigating = loading.Navigation is NavigationState.UnderWay,
				Retry = loading.Retry,
				SignedOutMeanwhile = loading.SignedOutMeanwhile,
			}),
		WindowState.Fallback { Document: true, Origin: { } origin } fallback => To(
			new WindowState.Shown(origin, null)
			{
				Navigating = fallback.Navigating,
				Retry = fallback.Retry,
				SignedOutMeanwhile = fallback.SignedOutMeanwhile,
			}),
		_ => Unchanged,
	};

	/// <summary>
	/// The page covered at a page <c>hello</c> (any version, <paramref name="asking"/>: the app's) or a <c>bye</c>: what
	/// the window waited for and a <c>ready</c> kept dropped; then the app's <c>hello</c> sent if asking, else the
	/// pointer given again. Nothing while no page of the signed-in Pi is there.
	/// </summary>
	(WindowMachine, IReadOnlyList<WindowEffect>) Covered(bool asking)
	{
		WindowState covered;
		switch (State)
		{
			case WindowState.Loading loading:
				covered = loading with
				{
					Asked = null,
					Navigation = loading.Navigation is NavigationState.UnderWay
						? new NavigationState.UnderWay(false)
						: new NavigationState.None(),
					// The page's `hello` ends the silence of Show anyway; a `bye` does not.
					Silent = loading.Silent && !asking,
				};
				break;
			case WindowState.Shown shown:
				// The document on screen stays the window's.
				covered = new WindowState.Loading(
					shown.Origin, true,
					shown.Navigating ? new NavigationState.UnderWay(false) : new NavigationState.None())
				{
					Retry = shown.Retry,
					Silent = shown.Asked is null && !asking,
					SignedOutMeanwhile = shown.SignedOutMeanwhile,
				};
				break;
			default:
				return Unchanged;
		}
		return (this with { State = covered }, [asking ? new WindowEffect.Hello() : new WindowEffect.GiveAgain()]);
	}

	/// <summary>
	/// The last known route once the page's <paramref name="route"/> is learned: it, if the window may load it after a
	/// sign-in (<see cref="Known"/>); else the one known before.
	/// </summary>
	string? Learned(string? route) => Known(route) ?? Route;

	/// <summary>
	/// <paramref name="route"/> if the window may load it after a sign-in: not under Pi Roam's own prefixes
	/// (<see cref="PageSignIn.OwnPrefixes"/>), which only the app's own steps use (as written: an escaped spelling is a
	/// page's route); else none.
	/// </summary>
	internal static string? Known(string? route) =>
		route is { } path && !PageSignIn.OwnPrefixes.Any(prefix => path.StartsWith(prefix, StringComparison.Ordinal))
			? path
			: null;

	/// <summary>
	/// Whether the window lost its Pi after a navigation committed or ended, in <paramref name="state"/>: covered with
	/// no navigation under way and none since the latest load that may still commit (a replaced one may yet bring a
	/// document of the Pi: <see cref="NavigationIds.Pending"/>), and either no document of the Pi is there (the route's
	/// load failed or was refused with no commit, or WebView2's error page committed: not
	/// <see cref="WindowState.Loading.Document"/>; another navigation's document of the Pi there is asked and shown
	/// instead) and the latest navigation failed as if the Pi were gone (<see cref="NavigationIds.LatestUnreachable"/>),
	/// or the document there was cut off before it was shown (<see cref="WindowState.Loading.CutOff"/>), in whichever
	/// order its failure and the end of a navigation away from it came. A navigation that ends in a download commits
	/// nothing and leaves the window's document there, shown or still covered. A load of the document cancelled by a
	/// newer navigation (WebView2's <c>OperationCanceled</c>) cuts nothing off: no sign of a Pi gone.
	/// </summary>
	public static bool LostThePi(WindowState state, NavigationIds navigations) =>
		state is WindowState.Loading { Navigation: NavigationState.None } loading && !navigations.Pending &&
		((navigations.LatestUnreachable && !loading.Document) || loading.CutOff);
}

/// <summary>What the window shows.</summary>
public abstract record WindowState
{
	/// <summary>The channel is asked for the Pi's origin.</summary>
	public sealed record Connecting : WindowState;

	/// <summary>No Pi answered, or the Pi could not be reached: the channel is asked again after a second.</summary>
	public sealed record WaitingForPi : WindowState;

	/// <summary>
	/// The Pi at <paramref name="Origin"/>'s <c>/_pi-roam/signed-in</c> loads; <paramref name="Document"/>: the latest
	/// commit since was a document of the Pi.
	/// </summary>
	public sealed record Opening(Uri Origin, bool Document) : WindowState;

	/// <summary>
	/// A script in the Pi at <paramref name="Origin"/>'s <c>/_pi-roam/signed-in</c> checks the sign-in kept.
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
	/// Signed in to the Pi at <paramref name="Origin"/>; its route loads once the window is measured.
	/// <paramref name="HelloOwed"/>: a document of the Pi committed or said <c>hello</c> meanwhile, so the app says
	/// <c>hello</c> once it has values to say it with.
	/// </summary>
	public sealed record Measuring(Uri Origin, bool HelloOwed) : WindowState;

	/// <summary>
	/// The page of the Pi at <paramref name="Origin"/> loads, covered. <paramref name="Document"/>: a document of the Pi
	/// committed since the load is there (none: nothing committed yet, an error page or an <c>about:</c> page, which
	/// never say ready). <paramref name="Navigation"/>: a navigation away from it under way, or none.
	/// </summary>
	public sealed record Loading(Uri Origin, bool Document, NavigationState Navigation) : WindowState
	{
		/// <summary>
		/// The navigation that committed the document failed as if the Pi were gone: it may never say ready.
		/// </summary>
		public bool CutOff { get; init; }

		/// <summary>
		/// The number of the latest <c>hello</c> the app sent, while its <c>ready</c> is awaited (none: no <c>ready</c>
		/// counts).
		/// </summary>
		public long? Asked { get; init; }

		/// <summary>A failed script's fresh <c>hello</c>.</summary>
		public Retry Retry { get; init; }

		/// <summary>
		/// The 8 s passed since the window entered loading (or since a new web view started in it): the cover offers
		/// Reload, and Show anyway over a document of the Pi.
		/// </summary>
		public bool Slow { get; init; }

		/// <summary>
		/// Covered after Show anyway (a <c>bye</c>, a <c>hello</c> in another version): the app still says nothing until
		/// the page's next <c>hello</c> or a commit.
		/// </summary>
		public bool Silent { get; init; }

		/// <summary>
		/// The document said <c>signedOut</c> while a navigation away was under way: kept until it ends, as a
		/// <c>ready</c> meanwhile is (a commit drops it, an end without one applies it).
		/// </summary>
		public bool SignedOutMeanwhile { get; init; }
	}

	/// <summary>
	/// The page of the Pi at <paramref name="Origin"/> is on screen, having answered the <c>hello</c> numbered
	/// <paramref name="Asked"/> (none: shown anyway, without the bridge, until the page's next <c>hello</c> or a
	/// commit).
	/// </summary>
	public sealed record Shown(Uri Origin, long? Asked) : WindowState
	{
		/// <summary>A navigation away from it is under way.</summary>
		public bool Navigating { get; init; }

		/// <summary>A failed script's fresh <c>hello</c>.</summary>
		public Retry Retry { get; init; }

		/// <inheritdoc cref="Loading.SignedOutMeanwhile"/>
		public bool SignedOutMeanwhile { get; init; }
	}

	/// <summary>
	/// The fallback, for <paramref name="Reason"/>, over the Pi at <paramref name="Origin"/> (none: no Pi's origin was
	/// known: connecting or waiting for a Pi); <paramref name="Document"/>: a document of the Pi is there, so Show
	/// anyway is offered.
	/// </summary>
	public sealed record Fallback(Uri? Origin, FallbackReason Reason, bool Document) : WindowState
	{
		/// <summary>The page's navigation under way, followed under the cover, for Show anyway.</summary>
		public bool Navigating { get; init; }

		/// <summary>The page's retry, followed under the cover, for Show anyway.</summary>
		public Retry Retry { get; init; }

		/// <summary>
		/// A <c>signedOut</c> the page there said during its navigation away, kept under the fallback as on the page
		/// (<see cref="Loading.SignedOutMeanwhile"/>): an end without a commit offers Sign in, not Show anyway.
		/// </summary>
		public bool SignedOutMeanwhile { get; init; }
	}

	/// <summary>
	/// The Pi the window signs in to or shows: none while connecting or waiting for a Pi, or under a fallback no Pi was
	/// signed in to.
	/// </summary>
	public Uri? Pi => this switch
	{
		Opening opening => opening.Origin,
		Checking checking => checking.Origin,
		Redeeming redeeming => redeeming.Origin,
		SignedOut signedOut => signedOut.Origin,
		Measuring measuring => measuring.Origin,
		Loading loading => loading.Origin,
		Shown shown => shown.Origin,
		Fallback fallback => fallback.Origin,
		_ => null,
	};

	/// <summary>
	/// The Pi whose page the bridge speaks with (its messages taken, the values sent): while measuring, loading, shown
	/// or under the fallback (where the page goes on; also a fallback a sign-in step reached, as on macOS); none signed
	/// out, where the page has nothing to hear under the cover, nor while signing in.
	/// </summary>
	public Uri? TrustedOrigin => this switch
	{
		Measuring measuring => measuring.Origin,
		Loading loading => loading.Origin,
		Shown shown => shown.Origin,
		Fallback fallback => fallback.Origin,
		_ => null,
	};

	/// <summary>Whether a sign-in is under way: connecting, waiting for a Pi, opening, checking or redeeming.</summary>
	public bool SigningIn => this is Connecting or WaitingForPi or Opening or Checking or Redeeming;

	/// <summary>Whether the window shows a progress indicator under the cover: it is on its way to the page.</summary>
	public bool Loads => this is not (WaitingForPi or SignedOut or Shown or Fallback);

	/// <summary>
	/// Whether the app speaks the bridge to the page it trusts: not to one shown anyway, until its next <c>hello</c> or
	/// a commit, nor signed out.
	/// </summary>
	public bool SpeaksBridge => this switch
	{
		Shown shown => shown.Asked is not null,
		Loading loading => !loading.Silent,
		// Signed out, the app has nothing to say to the page under the cover (and trusts no Pi there), as the twin.
		SignedOut => false,
		_ => true,
	};

	/// <summary>
	/// The fallback's reason, or <c>NotReady</c> for a page slow to say <c>ready</c>: what the cover says happened.
	/// </summary>
	public FallbackReason? Trouble => this switch
	{
		Fallback fallback => fallback.Reason,
		Loading { Slow: true } => FallbackReason.NotReady,
		_ => null,
	};

	/// <summary>
	/// Whether the cover offers Show anyway: a document of the Pi is there, in the fallback or slow to say
	/// <c>ready</c>.
	/// </summary>
	public bool OffersShowAnyway => this is Fallback { Document: true } or Loading { Slow: true, Document: true };

	/// <summary>Whether a navigation away from the page's document is under way (also under the fallback).</summary>
	internal bool NavigationUnderWay => this is Loading { Navigation: NavigationState.UnderWay } or
		Shown { Navigating: true } or Fallback { Navigating: true };

	/// <summary>The retry of a page loading, shown or under the fallback; none in any other state.</summary>
	internal Retry? PageRetry => this switch
	{
		Loading loading => loading.Retry,
		Shown shown => shown.Retry,
		Fallback fallback => fallback.Retry,
		_ => null,
	};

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
			} +
			(loading.Slow ? ", slow" : ""),
		Shown { Navigating: true } => "shown, navigating",
		Shown => "shown",
		Fallback fallback => "fallback: " + fallback.Reason switch
		{
			FallbackReason.Crashed => "crashed",
			FallbackReason.Unreachable => "unreachable",
			FallbackReason.SignInRefused => "signInRefused",
			FallbackReason.NotReady => "notReady",
			_ => fallback.Reason.ToString(),
		},
		_ => "",
	};

	/// <summary>This state with a navigation away from its page under way; any other unchanged.</summary>
	internal WindowState NavigationStarted() => this switch
	{
		// A navigation replacing one under way keeps what the document said meanwhile.
		Loading { Navigation: NavigationState.None } loading => loading with
		{
			Navigation = new NavigationState.UnderWay(false),
		},
		Shown shown => shown with { Navigating = true },
		// Followed under the cover for Show anyway.
		Fallback fallback => fallback with { Navigating = true },
		_ => this,
	};

	/// <summary>
	/// A ready for the values numbered <paramref name="sequence"/>: if it is the latest <c>hello</c>'s number or a later
	/// one and a document of the Pi is there, shows it, or keeps it while a navigation away is under way: also one
	/// another navigation committed while the latest was under way (it answered the latest <c>hello</c>: no error page,
	/// no document gone). Any other document's (one still there from before the load, an <c>about:</c> page) counts for
	/// nothing.
	/// </summary>
	internal WindowState Ready(long sequence) => this switch
	{
		Loading { Document: true, Asked: { } asked } loading when sequence >= asked =>
			loading.Navigation is NavigationState.UnderWay
				? loading with { Navigation = new NavigationState.UnderWay(true) }
				: new Shown(loading.Origin, asked) { Retry = loading.Retry },
		_ => this,
	};

	/// <summary>This state with its page's retry <paramref name="from"/> moved to <paramref name="to"/>.</summary>
	internal WindowState WithRetry(Retry from, Retry to) => this switch
	{
		Loading loading when loading.Retry == from => loading with { Retry = to },
		Shown shown when shown.Retry == from => shown with { Retry = to },
		Fallback fallback when fallback.Retry == from => fallback with { Retry = to },
		_ => this,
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

/// <summary>A failed script's fresh <c>hello</c> (D1).</summary>
public enum Retry
{
	/// <summary>None owed.</summary>
	Clear,

	/// <summary>Owed until no navigation is under way (the commit's <c>hello</c> carries it).</summary>
	Owed,

	/// <summary>Asked: its failure ends the retries, until a commit or a later <c>hello</c> that ran.</summary>
	Asking,
}

/// <summary>Why the window shows the fallback.</summary>
public enum FallbackReason
{
	/// <summary>
	/// The page's process ended, or WebView2's browser process (also during a sign-in step), after an automatic recovery
	/// and before a page was shown.
	/// </summary>
	Crashed,

	/// <summary>The Pi could not be reached after an automatic recovery before a page was shown.</summary>
	Unreachable,

	/// <summary>The owner links redeemed were refused twice.</summary>
	SignInRefused,

	/// <summary>A covered page's fresh <c>hello</c> failed too.</summary>
	NotReady,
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
	/// The person's Reload (on the fallback or a slow cover) or Sign in (on a signed-out one): a sign-in with the kept
	/// sign-in, then the route; <paramref name="Route"/>, the page's, if any.
	/// </summary>
	public sealed record SignInStarted(string? Route) : WindowEvent;

	/// <summary>The channel answered the Pi's <paramref name="Origin"/>.</summary>
	public sealed record Connected(Uri Origin) : WindowEvent;

	/// <summary>No Pi answered the channel.</summary>
	public sealed record NoPi : WindowEvent;

	/// <summary>The wait for a Pi is over.</summary>
	public sealed record Waited : WindowEvent;

	/// <summary>
	/// The check of the sign-in kept found <paramref name="Result"/>; <paramref name="AlreadyMeasured"/>: the window has
	/// its safe areas (read only for a valid one, which loads the route then).
	/// </summary>
	public sealed record Checked(SignInCheck Result, bool AlreadyMeasured) : WindowEvent;

	/// <summary>
	/// The owner link's redemption did <paramref name="Result"/>; <paramref name="AlreadyMeasured"/>: the window has its
	/// safe areas (read only for a sign-in kept, which loads the route then).
	/// </summary>
	public sealed record Redeemed(Redemption Result, bool AlreadyMeasured) : WindowEvent;

	/// <summary>The window has its first safe areas.</summary>
	public sealed record Measured : WindowEvent;

	/// <summary>
	/// WebView2 refused to load the sign-in's document or the route at once: no navigation started for it (this app's
	/// platform event).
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

	/// <summary>The page's process ended.</summary>
	public sealed record Crashed : WindowEvent;

	/// <summary>
	/// WebView2's browser process ended (this app's): the web view is done; <paramref name="Route"/>, the page's, if
	/// any.
	/// </summary>
	public sealed record BrowserGone(string? Route) : WindowEvent;

	/// <summary>
	/// The Pi could not be reached by a load, or the document was cut off with nothing under way (<c>LostThePi</c>);
	/// <paramref name="Route"/>, the page's, if any.
	/// </summary>
	public sealed record Lost(string? Route) : WindowEvent;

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

	/// <summary>
	/// The app's latest <c>hello</c> ran in the page, or can no longer fail (the bridge fell silent with it on its way,
	/// or said none).
	/// </summary>
	public sealed record Delivered : WindowEvent;

	/// <summary>A script the app sent at or after its latest <c>hello</c> failed.</summary>
	public sealed record ScriptFailed : WindowEvent;

	/// <summary>
	/// The page's bridge said <c>signedOut</c>, numbered <paramref name="Sequence"/> as the <c>hello</c> it answers: the
	/// page holds no sign-in.
	/// </summary>
	public sealed record SignedOut(long Sequence) : WindowEvent;

	/// <summary>The 8 s passed in loading.</summary>
	public sealed record Slow : WindowEvent;

	/// <summary>The person's Show anyway.</summary>
	public sealed record ShowAnyway : WindowEvent;
}

/// <summary>What the window does after a transition; each async one's result comes back as an event.</summary>
public abstract record WindowEffect
{
	/// <summary>Ask the channel for the Pi's origin: <c>Connected</c> or <c>NoPi</c>.</summary>
	public sealed record Ask : WindowEffect;

	/// <summary>Wait a second for a Pi: <c>Waited</c>.</summary>
	public sealed record Wait : WindowEffect;

	/// <summary>Load <paramref name="Origin"/>'s <c>/_pi-roam/signed-in</c> (PageSignIn): navigation events.</summary>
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

	/// <summary>Load <paramref name="Origin"/> with <paramref name="Route"/>: navigation events.</summary>
	public sealed record Load(Uri Origin, string Route) : WindowEffect;

	/// <summary>
	/// Reload the current address in place; <paramref name="Origin"/> with <paramref name="Route"/> when it is none of
	/// the Pi's pages outside <c>/_pi-roam/</c> (the sign-in's document, whose load the navigation decider cancels now).
	/// </summary>
	public sealed record Reload(Uri Origin, string Route) : WindowEffect;

	/// <summary>
	/// The web view is done (its browser process ended): a new one in a new environment, where the effects after this
	/// one run.
	/// </summary>
	public sealed record Recreate : WindowEffect;

	/// <summary>
	/// Send the app's <c>hello</c> with the current values and a new number, and tell it (<c>Said</c>), then how it
	/// ended (<c>Delivered</c>, <c>ScriptFailed</c>); none said is <c>Delivered</c> at once.
	/// </summary>
	public sealed record Hello : WindowEffect;

	/// <summary>
	/// Give the page the pointer again, its answers before forgotten: after a <c>hello</c> the page answers anew; a
	/// bridge that ended, or one of another version, answers no more.
	/// </summary>
	public sealed record GiveAgain : WindowEffect;
}
