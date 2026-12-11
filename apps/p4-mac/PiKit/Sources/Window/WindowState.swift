// What the window shows, as one explicit state machine (owner, 2026-11-30; and 2026-12-04: explicit for the window, the
// page and the sign-in): a pure function from a state and an event to the next state and its effects. The table is
// ERNDL-1474's section "The window's states (macOS and Windows apps)" with ERNDL-1185's "Recovery" rows, shared with
// the Windows app: the same states, events, effects and debug strings. Both run as
// `apps/p4/plugins/host-bridge/spec/reference-window.ts`, whose traces (`conformance.json`, `windowTraces`)
// this table passes (ConformanceTests.swift). The window model (PiWindowModel.swift) feeds it what happens (WebKit's
// navigations, the command channel, the sign-in's scripts, the page's bridge, the person's Reload, Sign in and Show
// anyway) and runs the effects it returns; how it derives the events from WebKit's is written there. The cover shows
// the state's debug line while the page is not on screen, and the fallback's words and actions.
//
// Signing in follows p4 (owner, 2026-12-04): the Pi's data store keeps one sign-in per Pi in the origin's
// `localStorage["pi.sign-in"]`, shared by the Pi's windows as by a browser's tabs. A window opens `/_p4/signed-in`
// (`opening`), checks the kept sign-in there (`checking`), redeems an owner link only when none is kept or the kept one
// is refused (`redeeming`), then measures the window and loads its last known route (`route`; the Pi's root when there
// is none). A page that says `signedOut` (it has no sign-in: ERNDL-1474, section 6, `signIn`) with the number of the
// latest `hello` or a newer one (told by number, as `ready`) puts the window in `signedOut`, whose cover offers Sign
// in; the `ready` after it does not uncover it. One heard during a navigation away waits for its end, as a `ready`
// meanwhile does: a commit drops it, an end without one applies it, also after Show anyway and under the fallback; a
// crash and a sign-in drop it with their document. Every state past `connecting` and `waitingForPi` names the Pi's
// origin: the bridge, the navigation decider and the dialogs trust what the state names, and nothing else
// (`trustedOrigin`, `navigations`).
//
// Recovery (ERNDL-1185, owner 2026-12-04) beside the state, in two fields: `recovered`, set by an automatic recovery
// and cleared when a page is shown or the person reloads or signs in, so a failure that finds it set goes to the
// `fallback` (one recovery between two pages shown); and `route`, the last known route. A page's process ended reloads
// it in place (never a sign-in); the Pi lost waits a second and signs in with the kept sign-in, as does a sign-in step
// that could not reach the Pi; a sign-in refused twice, a second failure and a covered page whose fresh `hello` failed
// too go to the fallback, which offers Reload, and Show anyway where a document of the Pi is there; under it the page
// goes on (its navigation, retry and document follow its events as in `loading`), for Show anyway. Waiting for the
// local Pi's socket is no recovery: it spends nothing. No timer decides an outcome: the 8 s one (`slow`) only offers
// Reload and Show anyway over a page that has not said `ready`.
//
// The cover follows the bridge's rules (ERNDL-1474, section 4, "The host"; the shared traces in
// `apps/p4/plugins/host-bridge/spec/fixture/conformance.json` run against this state and the bridge's numbers):
//
// - The window covers the page at each commit, at each page `hello` in any version and at each `bye`. A commit and a
//   page `hello` in the app's version have the app send its `hello` (`Effect.hello`), whose number the state then
//   waits for (`Event.said`): only a `ready` with that number or a later one shows the page, an older one is for a
//   `hello` before (maybe the document before's). A `bye` and a `hello` in another version drop what the window waits
//   for: nothing shows the page until a `ready` answers a `hello` the app sends later. Never after a timer.
// - Which document a message belongs to is told by number, never by when it came: the app learns of a commit from a
//   navigation event on another channel than the page's messages, in no order with them, so it says `hello` after each
//   commit, and the new document's `ready` to it is the one that counts. The page's own messages come in order over
//   one channel, a document's `bye` at its `pagehide` before the next document's `hello`, as long as both documents are
//   in one web content process; WebKit swaps it only for another site, and the window keeps to the Pi's. The limit:
//   in a swap, a `bye` of the document before coming after the next one's `hello` would drop the ask, and the page
//   would stay covered (the audit's note on ERNDL-1474).
// - Nothing of the page counts before a document of the Pi committed since the sign-in (`Loading.document`: on the
//   Pi's origin, no `about:` page; the document before the sign-in may still speak). The page is shown on a `ready`
//   that counts with no navigation away from it under way. A `ready` during such a navigation is kept, also when
//   another navigation replaces it (the page says `ready` once per `hello`, and a navigation cancelled fires no
//   `pagehide`, so no new `hello` comes): the document is shown once the latest navigation ends without a commit. A
//   commit, a page `hello` and a `bye` drop it.
// - The page is given the pointer again after each `hello` the app sends, at each `bye` and `hello` in another version,
//   and at a sign-in's start (`Effect.giveAgain`), its answers before forgotten.
// - A script the app sent that failed (`Event.scriptFailed`, D1): aborted by a navigation, the `hello` at its end or
//   the commit's carries what it carried; else the app says one fresh `hello`, and that one failing too leaves a shown
//   page shown, asking no more until a commit or a later `hello` that ran, and gives a covered one the fallback.

import Foundation

/// The window as its table runs: the state, the two fields recovery reads (ERNDL-1185), and the number a `signedOut`
/// is told by.
struct WindowMachine: Equatable {
	/// What the window shows.
	private(set) var state = WindowState.connecting
	/// An automatic recovery since the last page shown: a failure that finds it set goes to the fallback.
	private(set) var recovered = false
	/// The last known route: path, query and fragment of the Pi's page, never one under `/_p4/`.
	private(set) var route: String?
	/// The number of the latest `hello` the app sent the document there, until it leaves (a `bye`, a `hello` in another
	/// version, a commit, a crash, a sign-in): a `signedOut` counts with it or a newer one (ERNDL-1474, section 6),
	/// also after its `ready` and over a page shown anyway, as the reference host's.
	private(set) var latestHello: Int?

	/// A window just opened (`connecting`, its `ask` under way), its route a restored window's or none.
	init(route: String? = nil) {
		learn(route)
	}

	/// A window in `state` with its fields as given: where a row of the table starts.
	init(_ state: WindowState, recovered: Bool, route: String? = nil) {
		self.state = state
		self.recovered = recovered
		learn(route)
		latestHello =
			switch state {
			case .loading(let loading): loading.asked
			case .shown(let shown): shown.asked
			default: nil
			}
	}

	/// Takes `event`: the state it leads to, and what the window model does for it.
	mutating func take(_ event: WindowState.Event) -> [WindowState.Effect] {
		let before = state
		let effects = transition(event)
		keepLatestHello(after: event)
		// The 8 s timer runs while the window stays in `loading`: a new document there keeps what it found.
		if case .loading(var loading) = state, case .loading(let earlier) = before, earlier.slow, !loading.slow {
			loading.slow = true
			state = .loading(loading)
		}
		if state.isShown { recovered = false }
		return effects
	}

	/// Keeps `latestHello` with the document `event` leaves the window with: a `hello` said under the fallback (a
	/// retry's) is the latest too (Astra and Opus, review round 58).
	private mutating func keepLatestHello(after event: WindowState.Event) {
		switch (event, state) {
		case (.said(let hello), .loading), (.said(let hello), .shown), (.said(let hello), .fallback):
			latestHello = hello
		case (.bye, _), (.foreignHello, _), (.committed, _), (.crashed, _): latestHello = nil
		case (_, .loading), (_, .shown), (_, .fallback): break
		default: latestHello = nil
		}
	}

	private mutating func transition(_ event: WindowState.Event) -> [WindowState.Effect] {
		switch event {
		case .runStarted:
			// A sign-in step's effect went with the run before: the sign-in starts over, its route and recovery kept.
			// Anywhere else the window is as it was (owner, 2026-12-05: the window picks up where it is).
			guard state.isSigningIn else { return [] }
			state = .connecting
			return [.giveAgain, .ask]
		case .signInStarted(let route):
			// One sign-in at a time: a sign-in under way goes on.
			guard !state.isSigningIn else { return [] }
			return signIn(route)
		case .connected, .noPi, .waited, .checked, .redeemed:
			return signingIn(event)
		case .signedOut(let sequence):
			// Told by number, as `ready` (ERNDL-1474, section 6): only from a document of the Pi there, with the latest
			// `hello`'s number or a newer one (`latestHello`). One of a document before (a crash, a commit since, a
			// `bye`) counts for nothing, and the new document's commit asks again. During a navigation away it waits
			// for its end, as a `ready` meanwhile does (ERNDL-1474, the window's states). The fallback waits for the
			// person.
			guard let latestHello, sequence >= latestHello else { return [] }
			switch state {
			case .loading(var loading) where loading.document && loading.navigation != nil:
				loading.navigation?.signedOutMeanwhile = true
				state = .loading(loading)
			case .shown(var shown) where shown.navigating:
				shown.signedOutMeanwhile = true
				state = .shown(shown)
			case .loading(let loading) where loading.document:
				state = .signedOut(origin: loading.origin)
			case .shown(let shown):
				state = .signedOut(origin: shown.origin)
			default:
				break
			}
			return []
		case .measured:
			guard case .measuring(let origin, let helloOwed) = state else { return [] }
			let effects = load(origin)
			return helloOwed ? effects + [.hello] : effects
		case .navigationStarted:
			state = state.navigationStarted
			return []
		case .committed(let document, let settled):
			return committed(document: document, settled: settled)
		case .navigationEnded(let settled):
			return navigationEnded(settled: settled)
		case .cutOff:
			guard case .loading(var loading) = state, loading.document else { return [] }
			loading.cutOff = true
			state = .loading(loading)
			return []
		case .crashed:
			// The fallback's document is gone: no Show anyway over it, and its `signedOut` kept meanwhile goes with it
			// (Astra, review round 49).
			if case .fallback(var fallback) = state {
				fallback.document = false
				fallback.signedOutMeanwhile = false
				state = .fallback(fallback)
				return []
			}
			return crashed()
		case .lost(let route):
			guard let page = state.page else { return [] }
			learn(route)
			return unreachable(page.origin, document: page.document, before: [.giveAgain])
		case .hello:
			if case .measuring(let origin, _) = state {
				state = .measuring(origin: origin, helloOwed: true)
				return []
			}
			return covered(asking: true)
		case .foreignHello, .bye:
			if case .measuring(let origin, _) = state {
				state = .measuring(origin: origin)
				return []
			}
			return covered(asking: false)
		case .ready(let sequence):
			state = state.ready(sequence: sequence)
			return []
		case .said(let hello):
			switch state {
			case .loading(var loading):
				loading.asked = hello
				state = .loading(loading)
			case .shown(var shown):
				// A fresh `hello` on a shown page (a failed script's): answers about the pointer count with its values.
				shown.asked = hello
				state = .shown(shown)
			default:
				return []
			}
			return [.giveAgain]
		case .delivered:
			// The latest `hello` ran or can no longer fail: the retry it was, or one whose own `hello` failed before,
			// ends.
			state = state.retry(.asking, becomes: .clear)
			return []
		case .scriptFailed:
			return scriptFailed()
		case .slow:
			guard case .loading(var loading) = state else { return [] }
			loading.slow = true
			state = .loading(loading)
			return []
		case .showAnyway:
			return showAnyway()
		}
	}

	/// The person's Reload or Sign in: a sign-in with the kept sign-in first.
	private mutating func signIn(_ route: String?) -> [WindowState.Effect] {
		learn(route)
		recovered = false
		state = .connecting
		return [.giveAgain, .ask]
	}

	/// The sign-in's steps: each result moves only the state that asked for it.
	private mutating func signingIn(_ event: WindowState.Event) -> [WindowState.Effect] {
		switch (state, event) {
		case (.connecting, .connected(let origin)):
			state = .opening(origin: origin, document: false)
			return [.open(origin: origin)]
		case (.connecting, .noPi):
			// Waiting for the local Pi's socket is not a recovery: it spends nothing and sets nothing.
			state = .waitingForPi
			return [.wait]
		case (.waitingForPi, .waited):
			state = .connecting
			return [.ask]
		case (.checking(let origin), .checked(let checked)):
			switch checked {
			case .valid(let measured): return signedIn(origin, measured: measured)
			case .none, .refused: return redeem(origin, refusedOnce: false)
			case .failed: return unreachable(origin, document: false, before: [])
			}
		case (.redeeming(let origin, let refusedOnce), .redeemed(let redeemed)):
			switch redeemed {
			case .kept(let measured): return signedIn(origin, measured: measured)
			// The link was used up before the app redeemed it (someone asked for another): a fresh one once more.
			case .refused where !refusedOnce: return redeem(origin, refusedOnce: true)
			case .refused: return fallback(origin, .signInRefused, document: false)
			case .failed: return unreachable(origin, document: false, before: [])
			}
		default:
			return []
		}
	}

	private mutating func redeem(_ origin: URL, refusedOnce: Bool) -> [WindowState.Effect] {
		state = .redeeming(origin: origin, refusedOnce: refusedOnce)
		return [.redeem(origin: origin)]
	}

	/// Signed in to `origin`: the route loads now if the window is `measured`, else once it is.
	private mutating func signedIn(_ origin: URL, measured: Bool) -> [WindowState.Effect] {
		guard measured else {
			state = .measuring(origin: origin)
			return []
		}
		return load(origin)
	}

	/// The last known route's load (the owner's amendment: the root only when there is none): a navigation under way,
	/// no document of the Pi committed since the sign-in.
	private mutating func load(_ origin: URL) -> [WindowState.Effect] {
		state = .loading(WindowState.Loading(origin: origin, document: false, navigation: WindowState.Navigation()))
		return [.load(origin: origin, route: route ?? "/")]
	}

	/// The Pi could not be reached: wait for it and sign in again once, else the fallback.
	private mutating func unreachable(_ origin: URL, document: Bool, before: [WindowState.Effect]) -> [WindowState
		.Effect]
	{
		guard !recovered else { return before + fallback(origin, .unreachable, document: document) }
		recovered = true
		state = .waitingForPi
		return before + [.wait]
	}

	/// The page's process ended: reloaded in place once, with the sign-in and the route kept.
	private mutating func crashed() -> [WindowState.Effect] {
		guard let page = state.page else { return [] }
		guard !recovered else { return [.giveAgain] + fallback(page.origin, .crashed, document: false) }
		recovered = true
		// A `signedOut` kept meanwhile dies with its document (Astra, review round 48: a failed reload applied it).
		state = .loading(
			WindowState.Loading(origin: page.origin, document: false, navigation: WindowState.Navigation()))
		return [.giveAgain, .reload(origin: page.origin, route: route ?? "/")]
	}

	/// The fallback, keeping a page's navigation under way and its retry for Show anyway (none from a sign-in step).
	private mutating func fallback(_ origin: URL, _ reason: WindowState.Reason, document: Bool) -> [WindowState.Effect]
	{
		var fallback = WindowState.Fallback(origin: origin, reason: reason, document: document)
		switch state {
		case .loading(let loading):
			fallback.navigating = loading.navigation != nil
			fallback.retry = loading.retry
			fallback.signedOutMeanwhile = document && loading.navigation?.signedOutMeanwhile == true
		case .shown(let shown):
			fallback.navigating = shown.navigating
			fallback.retry = shown.retry
			fallback.signedOutMeanwhile = document && shown.signedOutMeanwhile
		default:
			break
		}
		state = .fallback(fallback)
		return []
	}

	private mutating func committed(document: Bool, settled: Bool) -> [WindowState.Effect] {
		switch state {
		case .opening(let origin, _):
			state = .opening(origin: origin, document: document)
			return []
		case .measuring(let origin, _) where document:
			// A document of the Pi in the web view before the window was measured: it is owed the app's `hello` once
			// the app has values (Astra, review round 32); nothing of it counts before the route commits.
			state = .measuring(origin: origin, helloOwed: true)
			return []
		case .loading(let loading):
			return commit(loading.origin, document: document, navigating: loading.navigation != nil && !settled)
		case .shown(let shown):
			return commit(shown.origin, document: document, navigating: shown.navigating && !settled)
		case .fallback(var fallback):
			// Show anyway only over the document there now (Astra, review round 38: an `about:` page after it); as any
			// commit, it settles the navigation unless another may still commit, and clears the retry.
			fallback.document = document
			fallback.navigating = fallback.navigating && !settled
			fallback.retry = .clear
			fallback.signedOutMeanwhile = false
			state = .fallback(fallback)
			return []
		default:
			// The document before the sign-in, or one of a sign-in given up: it counts for nothing.
			return []
		}
	}

	/// A new document, covered and asked with the app's `hello`; a navigation that may still commit stays under way.
	///
	/// Its `hello` carries what a failed script carried.
	private mutating func commit(_ origin: URL, document: Bool, navigating: Bool) -> [WindowState.Effect] {
		let navigation = navigating ? WindowState.Navigation() : nil
		state = .loading(WindowState.Loading(origin: origin, document: document, navigation: navigation))
		return [.hello]
	}

	private mutating func navigationEnded(settled: Bool) -> [WindowState.Effect] {
		switch state {
		case .fallback(var fallback):
			// Followed under the cover for Show anyway; unsettled, another navigation is under way. A retry owed is
			// asked at a settled end, as on a page: Show anyway then finds none owed with nothing left to ask it.
			fallback.navigating = !settled
			var effects: [WindowState.Effect] = []
			if settled, fallback.retry == .owed {
				fallback.retry = .asking
				effects = [.hello]
			}
			state = .fallback(fallback)
			// A `signedOut` kept meanwhile: its document is there and has no sign-in, so Sign in is the offer.
			if settled, fallback.signedOutMeanwhile { state = .signedOut(origin: fallback.origin) }
			return effects
		case .opening(let origin, let document):
			guard settled else { return [] }
			guard document else { return unreachable(origin, document: false, before: []) }
			state = .checking(origin: origin)
			return [.check(origin: origin)]
		case .loading(var loading):
			// Not settled: another navigation is under way, also one whose start the window missed (WebPage's
			// navigation events of a load that failed end with it: Astra, review round 30).
			guard settled else {
				state = state.navigationStarted
				return []
			}
			let signedOut = loading.navigation?.signedOutMeanwhile == true
			if loading.navigation?.readyMeanwhile == true, let asked = loading.asked {
				state = .shown(WindowState.Shown(origin: loading.origin, asked: asked, retry: loading.retry))
			} else {
				loading.navigation = nil
				state = .loading(loading)
			}
			let effects = owedHello()
			if signedOut { state = .signedOut(origin: loading.origin) }
			return effects
		case .shown(var shown):
			shown.navigating = !settled
			let signedOut = settled && shown.signedOutMeanwhile
			shown.signedOutMeanwhile = shown.signedOutMeanwhile && !settled
			state = .shown(shown)
			let effects = settled ? owedHello() : []
			if signedOut { state = .signedOut(origin: shown.origin) }
			return effects
		default:
			return []
		}
	}

	/// A failed script's `hello` owed until no navigation is under way: asked now.
	private mutating func owedHello() -> [WindowState.Effect] {
		guard state.retry == .owed else { return [] }
		state = state.retry(.owed, becomes: .asking)
		return [.hello]
	}

	/// A failed script (D1): aborted by a navigation, owed to its end; else one fresh `hello`; its failure ends it.
	private mutating func scriptFailed() -> [WindowState.Effect] {
		switch state {
		case .loading(var loading):
			if loading.navigation != nil {
				loading.retry = .owed
			} else if loading.retry != .asking {
				loading.retry = .asking
				state = .loading(loading)
				return [.hello]
			} else {
				// The retry ends with it: after Show anyway, the next failure is owed its one fresh `hello` (Opus and
				// Astra, review round 41: as the reference).
				loading.retry = .clear
				state = .loading(loading)
				return fallback(loading.origin, .notReady, document: loading.document)
			}
			state = .loading(loading)
			return []
		case .shown(var shown):
			if shown.navigating {
				shown.retry = .owed
			} else if shown.retry != .asking {
				shown.retry = .asking
				state = .shown(shown)
				return [.hello]
			}
			// Its fresh `hello` failed too: a shown page stays shown, still asking, and asks no more until a commit or
			// a later `hello` that ran (the pointer given again with the fresh `hello` would fail too and ask again
			// without end: Astra, review round 38).
			state = .shown(shown)
			return []
		case .fallback(var fallback):
			// Under the cover the page goes on; where a covered page would get the fallback, the retry ends (Astra,
			// review round 44: else Show anyway restored it asking).
			if fallback.navigating {
				fallback.retry = .owed
			} else if fallback.retry != .asking {
				fallback.retry = .asking
				state = .fallback(fallback)
				return [.hello]
			} else {
				fallback.retry = .clear
			}
			state = .fallback(fallback)
			return []
		default:
			return []
		}
	}

	/// The person's Show anyway, over a document of the Pi: shown without the bridge until its next `hello` or a commit
	/// (ERNDL-1474, section 5), a navigation under way and a retry still so.
	private mutating func showAnyway() -> [WindowState.Effect] {
		switch state {
		case .loading(let loading) where loading.slow && loading.document:
			state = .shown(
				WindowState.Shown(
					origin: loading.origin, asked: nil, navigating: loading.navigation != nil, retry: loading.retry,
					signedOutMeanwhile: loading.navigation?.signedOutMeanwhile == true))
		case .fallback(let fallback) where fallback.document:
			state = .shown(
				WindowState.Shown(
					origin: fallback.origin, asked: nil, navigating: fallback.navigating, retry: fallback.retry,
					signedOutMeanwhile: fallback.signedOutMeanwhile))
		default:
			break
		}
		return []
	}

	/// The page covered, a `ready` kept dropped, nothing awaited; then the app's `hello` sent if `asking`, else the
	/// pointer given again.
	///
	/// Nothing while no page of the signed-in Pi is there.
	private mutating func covered(asking: Bool) -> [WindowState.Effect] {
		switch state {
		case .loading(var loading):
			loading.asked = nil
			loading.navigation = loading.navigation.map {
				WindowState.Navigation(signedOutMeanwhile: $0.signedOutMeanwhile)
			}
			// The page's `hello` ends the silence of Show anyway; a `bye` does not (Astra, review round 39).
			loading.silent = loading.silent && !asking
			state = .loading(loading)
		case .shown(let shown):
			// The document on screen stays the window's: its dialogs still come.
			let navigation =
				shown.navigating ? WindowState.Navigation(signedOutMeanwhile: shown.signedOutMeanwhile) : nil
			state = .loading(
				WindowState.Loading(
					origin: shown.origin, document: true, navigation: navigation, retry: shown.retry,
					silent: shown.asked == nil && !asking))
		default:
			return []
		}
		return [asking ? .hello : .giveAgain]
	}

	/// Keeps `route` as the last known one if the window may load it after a sign-in: not under `/_p4/`, which only the
	/// app's own steps use.
	private mutating func learn(_ route: String?) {
		guard let route, !route.hasPrefix("/_p4/") else { return }
		self.route = route
	}
}

/// What the window shows.
enum WindowState: Equatable {
	/// Asking the Pi's command channel for its origin.
	case connecting
	/// No Pi answered on this Mac, or the Pi could not be reached: asked again after a second (the window starts
	/// none: the app's start is beside the table, LocalPi.swift).
	case waitingForPi
	/// Loading `origin/_p4/signed-in`, where the sign-in is checked and kept; `document`: it committed.
	case opening(origin: URL, document: Bool)
	/// Checking the sign-in kept for `origin` against `/_p4/signed-in`.
	case checking(origin: URL)
	/// Redeeming a fresh owner link; `refusedOnce`: the link before was refused (used up meanwhile).
	case redeeming(origin: URL, refusedOnce: Bool)
	/// The page said it has no sign-in: the cover offers Sign in.
	case signedOut(origin: URL)
	/// Signed in: the route loads once the window's first safe areas are measured; a page `hello` or a commit of a
	/// document of the Pi meanwhile (`helloOwed`) has the app say `hello` then, once it has values to say it with
	/// (ERNDL-1474, section 4, the host's rule 2; Astra, review rounds 31 and 32).
	case measuring(origin: URL, helloOwed: Bool = false)
	/// The page of the signed-in Pi is covered until it is ready.
	case loading(Loading)
	/// The page is on screen.
	case shown(Shown)
	/// What happened, with Reload, and Show anyway where a document of the Pi is there (ERNDL-1185).
	case fallback(Fallback)

	/// What a covered window waits for, and a navigation away from its document.
	struct Loading: Equatable {
		/// The Pi's origin.
		var origin: URL
		/// Whether a document of the Pi committed since the sign-in (on its origin, no `about:` page): its dialogs come
		/// to the window, and only its `ready` counts.
		var document: Bool
		/// Whether that document's load failed after its commit (the connection lost mid-document): it may
		/// never say `ready`.
		///
		/// The document's, not its handshakes' (Astra and Opus, review rounds 29 and 30).
		var cutOff = false
		/// The number of the latest `hello` the app sent, while its `ready` is awaited; none while no `ready` counts.
		var asked: Int?
		/// None, or a navigation away from the document under way and whether it said `ready` meanwhile.
		var navigation: Navigation?
		/// A failed script's fresh `hello`.
		var retry = Retry.clear
		/// The 8 s passed since the window entered `loading`: the cover offers Reload, and Show anyway over a document.
		var slow = false
		/// Covered after Show anyway (a `bye`, a `hello` in another version): the app still says nothing until the
		/// page's next `hello` or a commit.
		var silent = false
	}

	/// The document on screen.
	struct Shown: Equatable {
		/// The Pi's origin.
		var origin: URL
		/// The number of the latest `hello` the app sent: the page's answers about the pointer count with it or later.
		///
		/// None: shown anyway, without the bridge, which says nothing until the page's next `hello` or a commit.
		var asked: Int?
		/// Whether a navigation away from it is under way.
		var navigating = false
		/// A failed script's fresh `hello`.
		var retry = Retry.clear
		/// Whether it said `signedOut` while a navigation away was under way (`Navigation.signedOutMeanwhile`).
		var signedOutMeanwhile = false
	}

	/// A navigation away from the covered document under way.
	struct Navigation: Equatable {
		/// Whether the document said a `ready` that counts meanwhile.
		var readyMeanwhile = false
		/// Whether the document said `signedOut` meanwhile: applied when the navigation ends without a commit, dropped
		/// by a commit (the next document speaks for itself).
		var signedOutMeanwhile = false
	}

	/// A failed script's fresh `hello` (D1).
	enum Retry: Equatable {
		/// None owed.
		case clear
		/// Owed until no navigation is under way (the commit's `hello` carries it).
		case owed
		/// Asked: its failure ends the retries, until a commit or a later `hello` that ran.
		case asking
	}

	/// The fallback: the Pi's origin, what happened, and whether a document of the Pi is there (Show anyway).
	struct Fallback: Equatable {
		var origin: URL
		var reason: Reason
		var document: Bool
		/// The page's navigation under way, followed under the cover, for Show anyway.
		var navigating = false
		/// The page's retry, followed under the cover, for Show anyway.
		var retry = Retry.clear
		/// Whether the page said `signedOut` during its navigation away (`Navigation.signedOutMeanwhile`).
		var signedOutMeanwhile = false
	}

	/// Why the window shows the fallback.
	enum Reason: String, Equatable {
		/// The page's process ended again before a page was shown.
		case crashed
		/// The Pi could not be reached again after a wait.
		case unreachable
		/// The owner links redeemed were refused twice.
		case signInRefused
		/// A covered page's fresh `hello` failed too.
		case notReady
	}

	/// What the `check` script found.
	enum Checked: Equatable {
		/// `/_p4/signed-in` accepted the kept sign-in; `measured`: the window's safe areas are there already.
		case valid(measured: Bool)
		/// No sign-in is kept.
		case none
		/// `/_p4/signed-in` refused the kept sign-in (401); it stays kept until a redeem replaces it.
		case refused
		/// The document was not `/_p4/signed-in` any more, or the Pi answered otherwise or not at all.
		case failed
	}

	/// What the `redeem` effect did.
	enum Redeemed: Equatable {
		/// The sign-in p4 answered with is kept; `measured`: the window's safe areas are there already.
		case kept(measured: Bool)
		/// p4 refused the link (403): used up or expired.
		case refused
		/// No link, another answer (a redirect included), or the document was not `/_p4/signed-in` any more.
		case failed
	}

	/// What happened, as the window model tells it.
	enum Event: Equatable {
		/// A sign-in starts, with the kept sign-in first: the person's Reload or Sign in; `route`, the page's (if any).
		case signInStarted(route: String?)
		/// The command channel gave the Pi's origin.
		case connected(origin: URL)
		/// The command channel gave no Pi.
		case noPi
		/// The wait is over.
		case waited
		/// The `check` script's result.
		case checked(Checked)
		/// The `redeem` effect's result.
		case redeemed(Redeemed)
		/// The page says it has no sign-in (the bridge's `signedOut`, capability `signIn`; ERNDL-1474, section 6), in
		/// answer to the app's `hello` numbered `sequence`.
		case signedOut(sequence: Int)
		/// The window's safe areas were measured.
		case measured
		/// A navigation of the main frame started.
		case navigationStarted
		/// A new document committed: one of the Pi if `document`; `settled`: no navigation of this sign-in may still
		/// commit (always on macOS: WebKit keeps one main-frame provisional navigation, and a commit is that one's).
		case committed(document: Bool, settled: Bool)
		/// A navigation finished, failed or was cancelled; `settled`: no navigation may still commit (else another
		/// one is under way).
		case navigationEnded(settled: Bool)
		/// The document's load failed after its commit: the connection to the Pi was lost mid-document.
		case cutOff
		/// The page's web content process ended.
		case crashed
		/// The Pi could not be reached by a load, or the document was cut off with nothing under way; `route`, the
		/// page's.
		case lost(route: String?)
		/// The page's bridge said `hello` in the app's version.
		case hello
		/// The page's bridge said `hello` in another version: it speaks nothing the app does.
		case foreignHello
		/// The page's bridge said `bye`: the document is going away, or its bridge stopped.
		case bye
		/// The page said the values numbered `sequence` (or newer) are on screen.
		case ready(sequence: Int)
		/// The app sent its `hello` numbered `hello` (`Effect.hello`).
		case said(hello: Int)
		/// The app's latest `hello` ran in the page, or can no longer fail: the bridge fell silent with it on its way,
		/// or said none (silent); it may never have reached the page.
		case delivered
		/// A script the app sent the page failed.
		case scriptFailed
		/// The 8 s passed in `loading`.
		case slow
		/// The person's Show anyway.
		case showAnyway
		/// macOS's own: SwiftUI started the window's task (also when the window opens), giving up the one before with
		/// its effects under way.
		case runStarted
	}

	/// What the window model does for a transition.
	///
	/// `ask`, `wait`, `check` and `redeem` take time and bring their result back as an event; the others are
	/// done at once.
	enum Effect: Equatable {
		/// Ask the command channel for the Pi's origin: `connected` or `noPi`.
		case ask
		/// Wait a second: `waited`.
		case wait
		/// Load `origin/_p4/signed-in`, within 5 s.
		case open(origin: URL)
		/// Check the sign-in kept for `origin` in that document: `checked`.
		case check(origin: URL)
		/// Redeem a fresh owner link of `origin` in that document: `redeemed`.
		case redeem(origin: URL)
		/// Load `origin` + `route`.
		case load(origin: URL, route: String)
		/// Reload the current address in place; `origin` + `route` when it is none of the Pi's pages (the sign-in's
		/// document, whose load the decider cancels now).
		case reload(origin: URL, route: String)
		/// Send the app's `hello` and tell its number (`Event.said`), then how it ended (`delivered`: it ran or can no
		/// longer fail; `scriptFailed`).
		case hello
		/// Give the page the pointer again, forgetting its answers: after a `hello` the page answers anew; a bridge
		/// that ended (a `bye`) answers no more.
		case giveAgain
	}

	/// Which main-frame navigations the window allows (PageNavigation.swift).
	enum Navigations: Equatable {
		/// None: the window is connecting, checking or redeeming, and the document there stays put.
		case none
		/// Only the load of `origin/_p4/signed-in`: the document before the sign-in cannot navigate meanwhile.
		case signInDocument(origin: URL)
		/// The Pi's pages at `origin`, except `/_p4/signed-in`: Back from the root would land on a document that never
		/// says `ready`.
		case pi(origin: URL)
	}

	/// Whether the page is on screen.
	var isShown: Bool {
		if case .shown = self { return true }
		return false
	}

	/// Whether the cover shows a loading indicator: the window is on its way to the page.
	var isLoading: Bool {
		switch self {
		case .connecting, .opening, .checking, .redeeming, .measuring, .loading: true
		case .waitingForPi, .signedOut, .shown, .fallback: false
		}
	}

	/// Whether a sign-in is under way: one at a time.
	var isSigningIn: Bool {
		switch self {
		case .connecting, .waitingForPi, .opening, .checking, .redeeming: true
		case .signedOut, .measuring, .loading, .shown, .fallback: false
		}
	}

	/// The Pi's origin the state names, if any.
	var origin: URL? {
		switch self {
		case .connecting, .waitingForPi: nil
		case .opening(let origin, _), .checking(let origin), .redeeming(let origin, _), .signedOut(let origin),
			.measuring(let origin, _):
			origin
		case .loading(let loading): loading.origin
		case .shown(let shown): shown.origin
		case .fallback(let fallback): fallback.origin
		}
	}

	/// The Pi whose page the bridge and the dialogs trust: the signed-in one, none while signing in.
	var trustedOrigin: URL? {
		isSigningIn ? nil : origin
	}

	/// The main-frame navigations the window allows in this state.
	var navigations: Navigations {
		switch self {
		case .opening(let origin, _): .signInDocument(origin: origin)
		case .connecting, .waitingForPi, .checking, .redeeming: .none
		case .signedOut, .measuring, .loading, .shown, .fallback: origin.map { .pi(origin: $0) } ?? .none
		}
	}

	/// The page of the signed-in Pi, loading or shown: its origin, and whether a document of the Pi is there.
	var page: (origin: URL, document: Bool)? {
		switch self {
		case .loading(let loading): (loading.origin, loading.document)
		case .shown(let shown): (shown.origin, true)
		default: nil
		}
	}

	/// The fallback's reason, or `notReady` for a page slow to say `ready`: what the cover says happened.
	var trouble: Reason? {
		switch self {
		case .fallback(let fallback): fallback.reason
		case .loading(let loading) where loading.slow: .notReady
		default: nil
		}
	}

	/// Whether the cover offers Show anyway: a document of the Pi is there, in the fallback or slow to say `ready`.
	var offersShowAnyway: Bool {
		switch self {
		case .fallback(let fallback): fallback.document
		case .loading(let loading): loading.slow && loading.document
		default: false
		}
	}

	/// Whether the page's answer about the pointer with the values numbered `sequence` counts: one with the values of
	/// the latest `hello` or later, from a document of the Pi.
	func takesAnswers(_ sequence: Int) -> Bool {
		switch self {
		case .loading(let loading): loading.document && loading.asked.map { sequence >= $0 } ?? false
		case .shown(let shown): shown.asked.map { sequence >= $0 } ?? false
		default: false
		}
	}

	/// Whether the app speaks the bridge to the page: not to one shown anyway, until its next `hello` or a commit.
	var speaksBridge: Bool {
		switch self {
		case .shown(let shown): shown.asked != nil
		case .loading(let loading): !loading.silent
		// Signed out, the app has nothing to say to the page under the cover (Astra, review round 41: a page shown
		// anyway would have heard it again).
		case .signedOut: false
		default: true
		}
	}

	/// Whether the window lost the Pi: the document cut off mid-load (`Event.cutOff`) is still covered with no
	/// navigation under way, so it may never say `ready` (as the Windows app's `LostThePi`).
	///
	/// A document that said `ready` meanwhile is shown, not lost; a commit and a sign-in start anew.
	var lostThePi: Bool {
		guard case .loading(let loading) = self else { return false }
		return loading.cutOff && loading.navigation == nil
	}

	/// The retry of a page loading or shown.
	fileprivate var retry: Retry? {
		switch self {
		case .loading(let loading): loading.retry
		case .shown(let shown): shown.retry
		default: nil
		}
	}

	/// This state with a page's retry `from` moved to `to` (also one the fallback keeps); unchanged otherwise.
	fileprivate func retry(_ from: Retry, becomes to: Retry) -> WindowState {
		switch self {
		case .loading(var loading) where loading.retry == from:
			loading.retry = to
			return .loading(loading)
		case .shown(var shown) where shown.retry == from:
			shown.retry = to
			return .shown(shown)
		case .fallback(var fallback) where fallback.retry == from:
			fallback.retry = to
			return .fallback(fallback)
		default:
			return self
		}
	}

	fileprivate var navigationStarted: WindowState {
		switch self {
		case .loading(var loading):
			// A navigation replacing one under way keeps what the document said meanwhile.
			loading.navigation = loading.navigation ?? Navigation()
			return .loading(loading)
		case .shown(var shown):
			shown.navigating = true
			return .shown(shown)
		case .fallback(var fallback):
			// Followed under the cover for Show anyway (Astra and Opus, review round 41).
			fallback.navigating = true
			return .fallback(fallback)
		default:
			return self
		}
	}

	fileprivate func ready(sequence: Int) -> WindowState {
		// Nothing of the page counts before a document of the Pi committed since the sign-in: the document before the
		// sign-in may say `hello` and `ready` while the route loads (Opus and Astra, review round 29), and the commit
		// asks anew.
		guard case .loading(var loading) = self, loading.document, let asked = loading.asked, sequence >= asked else {
			return self
		}
		guard loading.navigation != nil else {
			return .shown(Shown(origin: loading.origin, asked: asked, retry: loading.retry))
		}
		loading.navigation?.readyMeanwhile = true
		return .loading(loading)
	}
}

extension WindowState: CustomStringConvertible {
	/// The state as the cover shows it, for whoever develops the app: plain words, not localized (the table's).
	var description: String {
		switch self {
		case .connecting: "connecting"
		case .waitingForPi: "waiting for Pi"
		case .opening: "opening the sign-in"
		case .checking: "checking the sign-in"
		case .redeeming: "redeeming an owner link"
		case .signedOut: "signed out"
		case .measuring: "measuring the window"
		case .loading(let loading): "loading: \(loading)"
		case .shown(let shown): shown.navigating ? "shown, navigating" : "shown"
		case .fallback(let fallback): "fallback: \(fallback.reason.rawValue)"
		}
	}
}

extension WindowState.Loading: CustomStringConvertible {
	/// Whether a document committed and was cut off, the `hello` awaited, a navigation under way, and whether the 8 s
	/// passed.
	var description: String {
		var parts = [document ? "document" : "no document"]
		if cutOff { parts.append("cut off") }
		if let asked { parts.append("asked \(asked)") }
		if let navigation { parts.append(navigation.readyMeanwhile ? "navigating, ready meanwhile" : "navigating") }
		if navigation?.signedOutMeanwhile == true { parts.append("signed out meanwhile") }
		if slow { parts.append("slow") }
		return parts.joined(separator: ", ")
	}
}
