// The window's model: the Pi it shows and the page showing it.
//
// What the window shows is one explicit state machine (WindowState.swift, ERNDL-1474's "The window's states" with
// ERNDL-1185's "Recovery"), which the model moves with what happens and whose effects it runs: the ones done at once in
// `apply` (a load, the app's `hello` through the bridge, BridgeOutbox.swift, the pointer given again), the ones that
// take time in the current run's task group, which brings their results back as events (with no run going on they are
// dropped, and a load waits: the next run starts a sign-in step over and the load). A result of a sign-in before, or of
// a run given up, belongs to no window any more and is dropped. So the model signs in (asks the Pi's connection,
// PiConnection.swift, for its origin, every second while no Pi answers: the window starts none, the app's start is
// LocalPi.swift's, whose end ends the wait at once; checks the sign-in kept in the Pi's own data store,
// PiDataStore.swift, and redeems a sign-in link only when none is kept or the kept one is refused, PageSignIn.swift),
// and loads the window's last known route (the route it last showed of the Pi, else its root) once the window's safe
// areas are measured, so the app has values to answer the page's `hello` with. The page shows by itself only once it
// said `ready` to the latest `hello` the app sent (the values with it are on screen); until then, and again for each
// new document (a reload, a page restored from the back-forward cache) and each page `hello` or `bye`, the window shows
// the cover in the page's background colour, so nothing flashes. The window and its cover follow the page's light or
// dark preference. The safe areas go to the page, the full-screen bar's forwarder on every change, and to the window's
// drag while the page is on screen; the pointer in the titlebar area goes from the window's drag to the page, the
// page's answers about it back to the drag. While the page is covered the web view does not keep the keyboard
// (PageKeyboard.swift). The table recovers from a failure once (a crashed page reloads in place, a lost Pi is waited
// for and signed in to again); a second one before a page is shown leaves the fallback on the cover, with the person's
// Reload and Show anyway.
//
// How the model derives the table's events from WebKit's (beside the table, as it asks):
// - WebPage's navigation events: a provisional start is `navigationStarted`; a commit is `committed`, a document of the
//   Pi if the history's current entry is on the state's origin (`page.url` may be a load's not yet committed), always
//   settled (WebKit keeps one main-frame provisional navigation, and a commit is that one's), and the document before's
//   dialogs are answered with cancel; `finished` is `navigationEnded`, settled unless WebKit is still loading (its end
//   may come after the next navigation started), and nothing when the web view has no address (the page's process
//   ended: WebPage reports that first).
// - A navigation's failure: a load that failed after its commit and could not reach the Pi is `cutOff` first; then
//   `navigationEnded`, settled unless WebKit is still loading (another navigation replaced it). Then the Pi is `lost`
//   when a load before its commit could not reach it (no connection, the connection lost, no answer in time), or when
//   the state lost it (`lostThePi`). A load that ended otherwise (the page's own redirect loop, an answer WebKit cannot
//   show) ends that navigation only.
// - The page's web content process ended (`webContentProcessTerminated`) is `crashed`; while signing in it first
//   ends the navigation under way, as a failure does, so a sign-in step reaches its failure through that end or its
//   script's. A page's document is gone, not shown: no `navigationEnded` then.
// - `navigationEnded(settled: false)`: WebKit is still loading, another navigation under way, also one whose start
//   went unseen (WebPage's events of a load that failed end with it).
// - `route` (in `lost` and `signInStarted`) is the address of the Pi's document the web view shows, path,
//   query and fragment: its history's current entry's, not a load's not yet committed.
// - The bridge's scripts: the latest `hello` that ran, or can no longer fail (the bridge fell silent with it on its
//   way, or said none), is `delivered`; a script sent since the latest `hello` that failed is `scriptFailed`
//   (BridgeOutbox.swift), unless the web view has no address then: the page's process ended, which is `crashed` alone.
//   WebKit fails the scripts under way, and any sent until a new process starts, before WebPage reports the end
//   (measured): taken as `scriptFailed`, a covered page's script and its fresh `hello` gave the fallback `notReady`
//   before the crash could reload the page (CI, 2026-12-09).
// - The page's bridge: `hello`, a `hello` in another version, `bye`, `ready` and `signedOut` (a page with no sign-in,
//   to the capability `signIn`) are the table's events of those names. A shown page's `drag` and its answers to the
//   app's asks for a file's address (`fileDrag`) go to the window's drag of files (FileDrag.swift), which a `hello` or
//   `bye` starts over.
// - `slow`: 8 s after the window entered `loading`, while it stays there.
// - SwiftUI starting the window's task again (`run`) is `runStarted`: the run before is given up, with its effects,
//   and the window picks up where it is (`run()`).
// - The person's Reload (on the fallback or a slow cover) and Sign in (on a signed-out one) are `signInStarted`, Show
//   anyway is `showAnyway`.
// - The Pi's windows needing a sign-in at the same time share one owner link's post (SignInFlight.swift): the first
//   posts, the others wait for it, holding nothing of their own (a window switched away goes at once), and keep the
//   sign-in it gave; a window also reuses a sign-in another kept before.
//
// Back and Forward (PageHistory.swift) go to the page of the Pi right behind or ahead in WebKit's list
// (`step`, `go`, PageHistory.swift), while the page is shown; found again at each change of the state, of the page's
// address, and at each `route` the page tells (the bridge's capability `route`: its history entry changed). The mouse's
// side buttons and the History menu's keys over the window go there too (PageHistory.swift). Home (`goHome`) has the page show the Pi's root
// through the bridge's `navigate`.

import AppKit
import OSLog
import Observation
import WebKit

@MainActor
@Observable
final class PiWindowModel {
	/// The window's table: its state, and what recovery reads.
	private(set) var machine: WindowMachine
	/// How many runs started: only the latest does the window's effects.
	@ObservationIgnored private(set) var runs = 0
	/// How many sign-ins started: an effect's result counts only in the sign-in that asked.
	@ObservationIgnored private var signIns = 0
	/// The current run's effects that take time, which its task group runs; none after it ended.
	@ObservationIgnored private var pending: AsyncStream<Pending>.Continuation?
	/// When the 8 s of the window's latest entry into `loading` are over.
	@ObservationIgnored private var slowAt = ContinuousClock.now
	/// How many times the window entered `loading`: the 8 s count only for the latest.
	@ObservationIgnored private var loadings = 0
	/// The page's light or dark preference, as it said last.
	@ObservationIgnored private(set) var appearance = Appearance.system

	let page: WebPage
	/// The Pi's own data store.
	@ObservationIgnored private let store: WKWebsiteDataStore
	/// The Pi's data store's identifier: its windows share one sign-in in flight by it.
	@ObservationIgnored private let storeID: UUID
	@ObservationIgnored private let connection: any PiConnection
	@ObservationIgnored private let bridge: HostBridge
	/// The files a drag carries out of the page (the bridge's `fileDrag`).
	@ObservationIgnored private let fileDrag: FileDrag
	/// The pointer in the titlebar area as the page hears of it: one for the page's life, so its numbers never start
	/// again (the window's drag uses it while the window is attached).
	@ObservationIgnored private let pointer: PagePointer
	@ObservationIgnored private let navigation: PageNavigation
	@ObservationIgnored let dialogs = PageDialogs()
	@ObservationIgnored private let tracker = ChromeTracker()
	@ObservationIgnored private(set) var forwarder: FullScreenClickForwarder?
	@ObservationIgnored private(set) var drag: TitlebarDrag?
	@ObservationIgnored private(set) var keyboard: PageKeyboard?
	@ObservationIgnored private(set) var shortcuts: HistoryShortcuts?
	@ObservationIgnored private weak var window: NSWindow?
	/// The window's close, followed while it is attached.
	@ObservationIgnored private var closing: Observers<PiWindowModel>?

	isolated deinit {
		follower?.cancel()
		if signing { SignInFlights.leave(storeID) }
		if let localFollower { localPi?.unfollow(localFollower) }
	}

	/// The model of a window showing the Pi `route` reaches, which `localPi` starts (none: nothing starts it), its page
	/// loading `shown` once signed in (the route the window last showed of that Pi; none: the Pi's root), asking
	/// `refreshPis` when the Pi stops answering; a link to another site goes to `open` (the person's browser).
	init(
		route: Pi.Route, shown: String? = nil, localPi: LocalPi? = nil,
		refreshPis: RefreshPisAction = RefreshPisAction(directory: nil),
		open: @escaping @MainActor (URL) -> Void = { NSWorkspace.shared.open($0) }
	) {
		machine = WindowMachine(route: shown)
		self.refreshPis = refreshPis
		// Made once, for the connection and the store alike.
		(connection, storeID) = route.connection()
		var configuration = WebPage.Configuration()
		store = WKWebsiteDataStore(forIdentifier: storeID)
		configuration.websiteDataStore = store
		bridge = HostBridge(configuration: &configuration)
		pointer = PagePointer { [outbox = bridge.outbox] at, ask in outbox.sendPointer(at: at, ask: ask) }
		fileDrag = FileDrag(
			outbox: bridge.outbox, origin: { [outbox = bridge.outbox] in outbox.origin },
			isPage: { [store] in $0.configuration.websiteDataStore === store })
		navigation = PageNavigation(open: open)
		page = WebPage(configuration: configuration, navigationDecider: navigation, dialogPresenter: dialogs)
		// In every configuration while the app is a developer's (`com.earendil.pi.dev`); the packaged app ties it to
		// its build configuration (ERNDL-1087).
		page.isInspectable = true
		bridge.outbox.page = page
		bridge.onMessage = { [weak self] message in self?.received(message) }
		bridge.outbox.onScript = { [weak self] outcome in self?.scriptEnded(outcome) }
		tracker.onChange = { [weak self] areas in self?.measured(areas) }
		follower = Self.follow(page, for: self)
		followAddress()
		self.localPi = localPi
		localFollower = localPi?.follow { [weak self] state in self?.localPiChanged(state) }
	}

	/// What starts the Pi this window shows, if anything.
	@ObservationIgnored private(set) var localPi: LocalPi?
	/// Asks the app's directory of Pis anew: when the Pi stops answering, the cover says what the directory then knows
	/// of it.
	@ObservationIgnored private let refreshPis: RefreshPisAction
	/// Whether the Pi answered since the window last began to wait for it, or the window opened: the next wait asks the
	/// directory anew.
	@ObservationIgnored private var answered = true
	@ObservationIgnored private var localFollower: UUID?

	/// A start that ended ends the window's wait for the Pi at once, in the same turn: its cover never shows the
	/// start's end over a Pi that is there by now, and the page comes up to a second sooner.
	///
	/// The wait it ends counts no more: each wait is numbered, and only the latest one's second counts (else the second
	/// of this one would end the next wait too, and two would ask in turn from then on: Astra, review round 1).
	private func localPiChanged(_ local: LocalPiState) {
		guard case .started = local else { return }
		askAgain()
	}

	/// How many waits for the Pi began: only the latest one's second counts.
	@ObservationIgnored private var waits = 0

	/// The window is there: measure it, drag it, pass the full-screen bar's clicks on, until it closes.
	func attach(to window: NSWindow) {
		// The view that hands the window over may be moved into it again (SwiftUI re-hosting it): attached once.
		guard self.window !== window else { return }
		// By the attachment, not the window, which is held weakly: one released without closing left its parts in.
		if closing != nil { detach() }
		self.window = window
		// No window tabs: any tabs are the page's (ERNDL-1107), and a tab bar would grow the bar the titlebar area is
		// measured from (Opus, review round 25). The app turns automatic tabbing off before its first window
		// (PiApp.swift: windows tabbed before their model is attached stay so, Opus, review round 26); this window
		// never joins one either.
		window.tabbingMode = .disallowed
		window.appearance = Self.look(of: appearance)
		// The window keeps the system's background: one of its own (the page's colour) makes AppKit paint the bar's row
		// opaque over a full-screen window, also in the transparent mode (measured, 2026-11-28). The cover hides the
		// window until the page is ready.
		forwarder = FullScreenClickForwarder(window: window)
		drag = TitlebarDrag(window: window, pointer: pointer)
		// The page's web view by its data store, the Pi's own.
		keyboard = PageKeyboard(window: window) { [store] in $0.configuration.websiteDataStore === store }
		fileDrag.window = window
		shortcuts = HistoryShortcuts(window: window) { [weak self] in self?.make($0) }
		// Its first measurement comes as a change (`measured`).
		tracker.attach(window)
		followCover()
		let closing = Observers(self)
		closing.observe(.willClose, of: window) { $0.detach() }
		self.closing = closing
	}

	/// Stops following the window: it closed, or it shows another Pi now (PiWindow.swift).
	func detach() {
		fileDrag.window = nil
		fileDrag.reset()
		forwarder?.stop()
		drag?.stop()
		keyboard?.stop()
		shortcuts?.stop()
		// Dropped, not only stopped: an answer or a state change coming before the run ends reaches none of them
		// (Opus, review round 21), nor does a page's dialog come to the closed window (Astra, review round 22: a
		// fetch's `alert` after the close began a sheet on it).
		forwarder = nil
		drag = nil
		keyboard = nil
		shortcuts = nil
		dialogs.window = nil
		tracker.detach()
		closing?.removeAll()
		closing = nil
		window = nil
	}

	/// Signs in to the Pi and runs the state's effects as long as the window is open (the page's navigations are
	/// followed for the model's life: `follow`); one run at a time, the one before given up.
	///
	/// A run started again (SwiftUI's task) picks the window up as it is: the page, the signed-out cover and the
	/// fallback stay; a sign-in step whose effect the run before took with it starts over, once this window's owner
	/// link post under way ended (its sign-in kept in its document, not spent: owner, 2026-12-05); a window still
	/// measuring loads its route once it is measured.
	func run() async {
		// A task SwiftUI gave up before it began starts nothing (Astra, review round 52).
		guard !Task.isCancelled else { return }
		runs += 1
		let run = runs
		let (effects, queue) = AsyncStream.makeStream(of: Pending.self)
		pending?.finish()
		pending = queue
		defer {
			queue.finish()
			if run == runs {
				pending = nil
				// Closed, or its task given up: it signs in no more.
				follow(signing: false)
			}
		}
		if let post { _ = await post.value }
		// Given up or replaced while it waited: the run after it picks the window up (Astra, review round 52).
		guard !Task.isCancelled, run == runs else { return }
		apply(.runStarted)
		let deferred = deferredLoad
		deferredLoad = nil
		switch state {
		case .loading:
			// The run before took its timer with it: what is left of the 8 s counts on (Astra, review round 52).
			pending?.yield(.slow(loading: loadings, at: slowAt, run: runs))
			// A load asked while no run went on (a crash's reload, say): started now, unless a navigation is under way:
			// its commit drops the load, its failure starts it (Astra, review round 55); one that never ends leaves it
			// to the 8 s cover's Reload.
			if let deferred {
				if page.isLoading { deferredLoad = deferred } else { start(deferred) }
			}
		case .measuring where tracker.current != nil:
			// Measured while no run went on: the route loads now.
			apply(.measured)
		default:
			break
		}
		// The effects are the run's children: given up with it, their results dropped.
		await withDiscardingTaskGroup { group in
			for await effect in effects {
				group.addTask { await self.perform(effect) }
			}
		}
	}

	/// What the window shows.
	var state: WindowState { machine.state }

	/// The person's Reload (on the fallback or a slow cover) or Sign in (on a signed-out one): a sign-in with the kept
	/// sign-in, then the page's route.
	func signIn() {
		apply(.signInStarted(route: route))
	}

	/// The cover's Reload of a Pi that does not answer, while the window waits for it: the Pi is asked at once.
	///
	/// Not once the wait's second is over: the wait it ends counts no more (as `localPiChanged`'s); with no run going
	/// on there is no wait.
	func askAgain() {
		guard case .waitingForPi = state, pending != nil else { return }
		apply(.waited)
	}

	/// The person's Show anyway: the page there, without the bridge until its next `hello` or a commit.
	func showAnyway() {
		apply(.showAnyway)
	}

	/// What the current run's task group runs: an effect that takes time and the sign-in that asked for it, the
	/// second of the wait for the Pi numbered `wait`, or the 8 s of the window's `loading` numbered `loading`.
	private enum Pending {
		case effect(WindowState.Effect, signIn: Int, run: Int)
		case wait(wait: Int, signIn: Int, run: Int)
		case slow(loading: Int, at: ContinuousClock.Instant, run: Int)
	}

	/// Runs `pending` and applies its result, if it still counts.
	private func perform(_ pending: Pending) async {
		switch pending {
		case .effect(let effect, let signIn, let run):
			// A sign-in anew gave up this one: its effects neither start nor count (a link redeemed for nothing would
			// use up another window's); nor do a run's after another replaced it (Astra, review round 53).
			guard !Task.isCancelled, signIn == signIns, run == runs, let event = await result(of: effect, signIn),
				!Task.isCancelled, signIn == signIns, run == runs
			else { return }
			apply(event)
		case .wait(let wait, let signIn, let run):
			guard (try? await Task.sleep(for: .seconds(1))) != nil, wait == waits, signIn == signIns, run == runs else {
				return
			}
			apply(.waited)
		case .slow(let loading, let at, let run):
			// A run replaced keeps no timer (Astra, review round 54); the next one schedules what is left of it.
			guard (try? await Task.sleep(until: at)) != nil, loading == loadings, run == runs else { return }
			apply(.slow)
		}
	}

	/// How long a page may take to say `ready` before the cover offers Reload and Show anyway (as Radius).
	static let slowAfter = Duration.seconds(8)

	/// What `effect`, of the sign-in numbered `signIn`, brings back, if anything.
	private func result(of effect: WindowState.Effect, _ signIn: Int) async -> WindowState.Event? {
		switch effect {
		case .ask:
			(try? await connection.origin()).map { .connected(origin: $0) } ?? .noPi
		case .check(let origin):
			.checked(checked(await checkKeptSignIn(on: origin, in: page)))
		// The wait is `Pending.wait`'s, numbered, the redeem `redeem(_:)`'s; the rest are done at once.
		case .wait, .redeem, .open, .load, .reload, .hello, .giveAgain:
			nil
		}
	}

	/// The `check` script's finding, as the state takes it.
	private func checked(_ kept: KeptSignIn) -> WindowState.Checked {
		switch kept {
		case .valid: .valid(measured: tracker.current != nil)
		case .none: .none
		case .refused: .refused
		case .failed: .failed
		}
	}

	/// Signs the page's document of `/_p4/signed-in` in to `origin` for the `redeem` effect of the current sign-in.
	///
	/// With the sign-in its document keeps, else the one the Pi's windows kept, while the Pi accepts it; else with the
	/// one a post of a fresh owner link gives, the Pi's one sign-in in flight (SignInFlight.swift), this window's own
	/// or another window's it waits for; once the one it waited for failed, the next one, shared too (each window
	/// retries once). Its result counts only in the sign-in and the run that asked.
	///
	/// In a task of its own, which holds the model only while it does a step: while it waits for a flight, a window
	/// switched away goes at once, with its page.
	private func redeem(_ origin: URL) {
		let (signIn, run) = (signIns, runs)
		Task { [weak self] in
			/// Whether this window retried once another window's flight it waited for failed.
			var retried = false
			while true {
				guard let found = await self?.foundSignIn(origin, signIn, run) else { return }
				guard case .needed(let held) = found else {
					if case .done(let outcome) = found { self?.redeemed(outcome, signIn, run) }
					return
				}
				guard let taken = self?.flight(to: origin, signIn, run) else { return }
				let (outcome, started): (Task<Redemption, Never>, Bool)
				switch taken {
				case .busy(let other):
					// Nothing of the window held while another origin's flight goes on; then it asks again.
					_ = await other.value
					continue
				case .started(let own): (outcome, started) = (own, true)
				case .joined(let other): (outcome, started) = (other, false)
				}
				// Nothing of the window held while the post goes on.
				let redemption = await outcome.value
				guard let self else { return }
				if post == outcome { post = nil }
				guard counts(signIn, run) else { return }
				switch (redemption, started) {
				case (.kept, true): return redeemed(.kept, signIn, run)
				case (.refused, true): return redeemed(.refused, signIn, run)
				case (.failed, true): return redeemed(.failed, signIn, run)
				case (.kept(let token), false):
					return redeemed(await reuse(token, over: held, origin, signIn, run), signIn, run)
				case (.refused, false), (.failed, false):
					// Another window's flight failed (it is gone by now): the next one, once.
					guard !retried else { return redeemed(.failed, signIn, run) }
					retried = true
				}
			}
		}
	}

	/// What a window found of a sign-in before it posts a link: done, or one needed over the one its document holds
	/// (`held`, refused), if any.
	private enum Found {
		case done(SignInOutcome)
		case needed(held: String?)
	}

	/// Whether the sign-in numbered `signIn` of the run numbered `run` still counts: no sign-in anew, a run going on.
	private func counts(_ signIn: Int, _ run: Int) -> Bool {
		signIn == signIns && run == runs && pending != nil
	}

	/// The sign-in the page's document keeps, or the one the Pi's windows kept, or that one is needed.
	///
	/// The document's while the Pi accepts it; else the Pi's windows', once the Pi accepts it (a refused one is never
	/// written over this document's); else one is needed. None if the sign-in no longer counts, also after a check: a
	/// late check touches no kept sign-in of the Pi's windows. A failed check fails it. What it finds valid is the Pi's
	/// windows' (`SignInFlights.kept`).
	private func foundSignIn(_ origin: URL, _ signIn: Int, _ run: Int) async -> Found? {
		guard counts(signIn, run) else { return nil }
		let held: String?
		let own = await checkKeptSignIn(on: origin, in: page)
		guard counts(signIn, run) else { return nil }
		switch own {
		case .valid(let token):
			keepForWindows(token, of: origin, signIn, run)
			return .done(.kept)
		case .failed: return .done(.failed)
		case .none: held = nil
		case .refused(let token): held = token
		}
		if let kept = SignInFlights.kept[storeID], kept.origin == origin {
			let checked = await checkSignIn(kept.token, on: origin, in: page)
			guard counts(signIn, run) else { return nil }
			switch checked {
			case .valid: return .done(await reuse(kept.token, over: held, origin, signIn, run))
			case .failed: return .done(.failed)
			case .none, .refused:
				forgetForWindows(kept.token, signIn, run)
			}
		}
		return .needed(held: held)
	}

	/// Keeps `token`, a sign-in of `origin` this window found valid, for the Pi's windows, while the sign-in numbered
	/// `signIn` of the run numbered `run` still counts: a late check keeps nothing once its window went.
	func keepForWindows(_ token: String, of origin: URL, _ signIn: Int, _ run: Int) {
		guard counts(signIn, run) else { return }
		SignInFlights.kept[storeID] = (origin, token)
	}

	/// Forgets `token`, a sign-in the Pi no longer accepts, for the Pi's windows, if they still keep it, while the
	/// sign-in numbered `signIn` of the run numbered `run` still counts.
	private func forgetForWindows(_ token: String, _ signIn: Int, _ run: Int) {
		guard counts(signIn, run), SignInFlights.kept[storeID]?.token == token else { return }
		SignInFlights.kept[storeID] = nil
	}

	/// The Pi's sign-in in flight to `origin` for this window (`SignInFlights.flight`): one under way, else this
	/// window's own, which asks for a fresh owner link and posts it in this page's document; none if the sign-in no
	/// longer counts.
	///
	/// Its own holds only the connection while it asks for the link: a window switched away meanwhile goes, and posts
	/// nothing. Once its post starts, it holds the window, its page with it, to the post's end, deliberately (a sign-in
	/// already sent finishes, with its window; bounded by the post): a window switched away meanwhile still gives the
	/// Pi's windows the sign-in the Pi gave, and goes with the post's end.
	private func flight(to origin: URL, _ signIn: Int, _ run: Int) -> SignInFlights.Taken? {
		guard counts(signIn, run) else { return nil }
		let connection = connection
		let taken = SignInFlights.flight(storeID, to: origin) { [weak self] () -> Redemption in
			guard let link = try? await connection.signInLink(for: origin) else { return .failed }
			// From here the window, its page with it, is held to its post's end, deliberately (a sign-in already sent
			// finishes, with its window). The post alone needs only the page: it finishes without the window held too
			// (aWindowSwitchedAwayWhileItsPostIsUnderWay… passes either way).
			guard let self, let page = pageToPost(signIn, run) else { return .failed }
			let redemption = await PiKit.redeem(link, on: origin, in: page)
			extendLifetime(self)
			return redemption
		}
		// A run started again waits for this window's own post (`run()`).
		if case .started(let outcome) = taken { post = outcome }
		return taken
	}

	/// The page to post a link in, while the sign-in numbered `signIn` of the run numbered `run` still counts.
	private func pageToPost(_ signIn: Int, _ run: Int) -> WebPage? {
		counts(signIn, run) ? page : nil
	}

	/// Applies how the sign-in numbered `signIn` of the run numbered `run` redeemed, if it still counts.
	private func redeemed(_ outcome: SignInOutcome, _ signIn: Int, _ run: Int) {
		guard counts(signIn, run) else { return }
		// Measured as the result is applied: a measurement while redeeming went to no state (Astra, review round 38).
		switch outcome {
		case .kept: apply(.redeemed(.kept(measured: tracker.current != nil)))
		case .refused: apply(.redeemed(.refused))
		case .failed: apply(.redeemed(.failed))
		}
	}

	/// This window's own post under way: a run started again waits for it, so the sign-in the Pi gives is kept in its
	/// document, not for another window's.
	@ObservationIgnored private var post: Task<Redemption, Never>?

	/// The page's navigations followed for the model's life (`follow`).
	@ObservationIgnored private var follower: Task<Void, Never>?

	/// Whether the window counts among its Pi's windows signing in (`SignInFlights.join`).
	@ObservationIgnored private var signing = false

	/// Counts the window among its Pi's windows signing in while it does (`signing`), else no more.
	private func follow(signing: Bool) {
		guard signing != self.signing else { return }
		self.signing = signing
		if signing { SignInFlights.join(storeID) } else { SignInFlights.leave(storeID) }
	}

	/// How a window's sign-in redeemed.
	private enum SignInOutcome {
		case kept, refused, failed
	}

	/// Keeps `token`, a sign-in of the Pi's windows the Pi accepted, over what the document held (`over`), while the
	/// sign-in still counts: one given up meanwhile writes nothing.
	///
	/// Another one there by then is checked: a valid one is kept; else `token` is kept over it, at most a few times
	/// (another page may remove or refuse what it holds meanwhile: Opus and Astra, review round 42).
	private func reuse(
		_ token: String, over: String?, _ origin: URL, _ signIn: Int, _ run: Int
	) async -> SignInOutcome {
		var over = over
		for _ in 0..<Self.keepTries {
			guard counts(signIn, run) else { return .failed }
			switch await keep(token, over: over, on: origin, in: page) {
			case .kept: return .kept
			case .failed: return .failed
			case .other: break
			}
			guard counts(signIn, run) else { return .failed }
			let checked = await checkKeptSignIn(on: origin, in: page)
			// A late check touches no kept sign-in of the Pi's windows.
			guard counts(signIn, run) else { return .failed }
			switch checked {
			case .valid(let found):
				keepForWindows(found, of: origin, signIn, run)
				return .kept
			case .failed: return .failed
			case .none: over = nil
			case .refused(let refused): over = refused
			}
		}
		return .failed
	}

	/// How many times a sign-in is kept over a document's storage that changed under it.
	private static let keepTries = 3

	private func measured(_ areas: SafeAreas) {
		forwarder?.area = areas.titlebarArea
		// The values before the drag's area (`apply` follows the cover): the page's answers come from its new layout
		// (Opus, review round 28).
		bridge.outbox.update(areas)
		// No run, no route loaded (a closed window's late measurement): the next run loads it. The geometry follows all
		// the same (Astra, review round 53).
		if case .measuring = state, pending == nil { return }
		apply(.measured)
	}

	/// Moves the window's state with `event` and runs what that transition asks for.
	private func apply(_ event: WindowState.Event) {
		let before = state
		var next = machine
		let effects = next.take(event)
		// Each new state in the system log (Logger+Pi.swift), its debug line public: what AppTests' LaunchTests times,
		// and what whoever develops the app reads
		// (`log stream --level info --predicate 'subsystem == "com.earendil.pi"'`).
		if next.state != before { Logger.window.info("window: \(next.state.description, privacy: .public)") }
		// A sign-in starts (also the run's): the results of the effects before belong to no window any more.
		// A load waiting for the next run is for the document it was asked about: a commit since is another's (Astra,
		// review round 54).
		if case .committed = event { deferredLoad = nil }
		let runStarted = if case .runStarted = event { true } else { false }
		if (runStarted && next.state.isSigningIn) || (!before.isSigningIn && next.state.isSigningIn) { signIns += 1 }
		machine = next
		// A route the table recorded is newer than the one the page left.
		switch event {
		case .signInStarted(let route?), .lost(let route?):
			if machine.route == route { lastRoute = route }
		default:
			break
		}
		followAnswers(from: before)
		// A sign-in only counts while a run does its steps.
		follow(signing: state.isSigningIn && pending != nil)
		switch (before, state) {
		case (.loading, _):
			break
		case (_, .loading):
			loadings += 1
			slowAt = .now + Self.slowAfter
			pending?.yield(.slow(loading: loadings, at: slowAt, run: runs))
		default:
			break
		}
		trust()
		followCover()
		// Not at each measurement while the window resizes: the history moves with the state, the address or a route.
		if state != before { followHistory() }
		for effect in effects {
			switch effect {
			case .open, .load, .reload:
				// With no run going on (the window gone, its model still held) a load waits for the next run (Astra,
				// review round 53); a sign-in's starts over then anyway.
				if pending == nil { deferredLoad = effect } else { start(effect) }
			// `said`, or `delivered` for one the app did not say: it leaves no retry asking.
			case .hello: if let next = bridge.outbox.execute(effect) { apply(next) }
			case .giveAgain: drag?.giveAgain()
			case .wait:
				waits += 1
				pending?.yield(.wait(wait: waits, signIn: signIns, run: runs))
			case .ask, .check:
				pending?.yield(.effect(effect, signIn: signIns, run: runs))
			// Outside the run's tasks: a window waiting for another's post holds nothing (`redeem(_:)`).
			case .redeem(let origin):
				if pending != nil { redeem(origin) }
			}
		}
	}

	/// Asks the directory anew when the Pi stops answering: as the window enters its first wait for the Pi since the Pi
	/// answered or the window opened, not at each second's wait after it (the table asks the Pi again every second).
	///
	/// Here, at the transition itself: a view following the state would see only the states it renders.
	private func followAnswers(from before: WindowState) {
		switch (before, state) {
		case (.waitingForPi, _):
			break
		case (_, .waitingForPi) where answered:
			answered = false
			refreshPis()
		case (_, let now) where now.origin != nil:
			answered = true
		default:
			break
		}
	}

	/// A load asked while no run went on, for the next run.
	@ObservationIgnored private var deferredLoad: WindowState.Effect?

	/// Starts the load `effect` asks for, instead of any load waiting.
	private func start(_ effect: WindowState.Effect) {
		deferredLoad = nil
		switch effect {
		case .open(let origin):
			_ = page.load(
				URLRequest(
					url: origin.appending(path: signedInPath), timeoutInterval: CommandChannel.timeout / .seconds(1)))
		case .load(let origin, let route):
			_ = page.load(Self.address(of: route, on: origin))
		case .reload(let origin, let route):
			// The current address only if it is one of the Pi's pages: after a crash before the route's document
			// committed it is still the sign-in's, whose load the decider cancels now.
			if let url = address, PageHistory.isPage(url, of: origin) {
				_ = page.reload()
			} else {
				_ = page.load(Self.address(of: route, on: origin))
			}
		default:
			break
		}
	}

	/// `origin` + `route` (a path with its query and fragment), on the origin whatever the route holds (`//notes` is a
	/// path here: Astra, review round 37); the root if that is no address.
	nonisolated static func address(of route: String, on origin: URL) -> URL {
		guard let pi = Origin(origin) else { return origin }
		return URL(string: pi.serialized + route) ?? origin
	}

	/// The route of `url`: its path, query and fragment, none under `/_p4/` (only the app's own steps use those).
	nonisolated static func route(of url: URL) -> String? {
		let path = url.path(percentEncoded: true)
		let route =
			(path.isEmpty ? "/" : path) + (url.query(percentEncoded: true).map { "?" + $0 } ?? "")
			+ (url.fragment(percentEncoded: true).map { "#" + $0 } ?? "")
		return route.hasPrefix("/_p4/") ? nil : route
	}

	/// The route the window shows of its Pi, for the window to load again when it comes back to it: the page's, else
	/// the latest it knew (`lastRoute`), else the one it was made with.
	var shownRoute: String? { route ?? lastRoute ?? machine.route }

	/// The latest route the window knew of its Pi's page while the page shows none: the one the page showed last, as
	/// its address changed (also within a document), or the one the table recorded since (a sign-in started, the Pi
	/// lost), whichever came last.
	@ObservationIgnored private var lastRoute: String?

	/// Keeps the page's route as its address changes, for the model's life.
	///
	/// It follows what `route` reads, the history's current entry (and the page's address, which moves with it).
	/// WebPage's navigation events come after the address moved: read there, the page may have gone on (to
	/// `about:blank`, say).
	private func followAddress() {
		withObservationTracking {
			_ = page.backForwardList.currentItem?.url
			_ = page.url
		} onChange: { [weak self] in
			Task { @MainActor in
				guard let self else { return }
				if let route = self.route { self.lastRoute = route }
				self.followHistory()
				self.followAddress()
			}
		}
	}

	/// The page's route, if the web view holds a page of the Pi the state names.
	private var route: String? {
		guard let url = address, PageNavigation.sameOrigin(url, state.origin) else { return nil }
		return Self.route(of: url)
	}

	/// The address of the document the web view shows, moves inside it included: its history's current entry's.
	///
	/// Not `page.url`, which is already a load's not yet committed, and none once the page's process ended.
	private var address: URL? {
		page.backForwardList.currentItem?.url
	}

	/// The address Back or Forward (`direction`) goes to: the page of the Pi right that way in the page's history
	/// (PageHistory.swift), while the page is shown; none while it is covered, where nothing a person sees would move.
	func step(_ direction: PageHistory.Direction) -> URL? {
		switch direction {
		case .back: steps.back
		case .forward: steps.forward
		}
	}

	/// Where Back and Forward go, as `followHistory` found last.
	private var steps = Steps()

	/// The addresses Back and Forward go to, if any.
	struct Steps: Equatable {
		var back: URL?
		var forward: URL?
	}

	/// Finds where Back and Forward go now: at each change of the window's state, of the page's address, and of its
	/// history entry.
	///
	/// WebKit's list is read as it is, but it observes nothing: `WebPage.backForwardList` tells no change, and makes
	/// its items anew at each read (measured). A new document is a change of the window's state; a move the page makes
	/// inside it changes its address (`followAddress`), also one its bridge does not tell (Show anyway, a route too long
	/// for it); a traversal, whose address may change before WebKit's list, and a move to an entry at the same address
	/// (Back off a sheet) the page's `route` tells (the host bridge's capability), as it changed its history entry.
	private func followHistory() {
		// `Steps` is Equatable: setting the same steps again tells no observer.
		steps = Steps(back: item(.back)?.url, forward: item(.forward)?.url)
	}

	/// The item of WebKit's list Back or Forward (`direction`) goes to now, while the page is shown.
	private func item(_ direction: PageHistory.Direction) -> WebPage.BackForwardList.Item? {
		guard case .shown(let shown) = state else { return nil }
		// Relative to the current item.
		let item =
			switch direction {
			case .back: page.backForwardList[-1]
			case .forward: page.backForwardList[1]
			}
		return item.flatMap { PageHistory.isPage($0.url, of: shown.origin) ? $0 : nil }
	}

	/// Whether the person's Home goes anywhere: while the page is shown.
	var canGoHome: Bool { state.isShown }

	/// The person's Home: the page shows the Pi's root, as a window switched to the Pi with no route of it does (the
	/// Pi's home app draws it), in a new history entry, without a reload; Back returns.
	func goHome() {
		guard state.isShown else { return }
		bridge.outbox.sendNavigate(to: "/")
	}

	/// The person's Home, Back or Forward (`move`), from the keys or the mouse's side buttons.
	func make(_ move: HistoryShortcuts.Move) {
		switch move {
		case .home: goHome()
		case .back: go(.back)
		case .forward: go(.forward)
		}
	}

	/// The person's Back or Forward (`direction`): the page goes to the item that way, if there is one.
	func go(_ direction: PageHistory.Direction) {
		guard let item = item(direction) else { return }
		_ = page.load(item)
	}

	/// Has the bridge, the dialogs and the navigation decider trust what the state names, and nothing else.
	private func trust() {
		let trusted = state.trustedOrigin
		// Set only when it changes: each setting drops the bridge's messages on their way (a sign-in anew).
		if bridge.origin != trusted { bridge.origin = trusted }
		bridge.outbox.speak(as: state)
		if dialogs.origin != trusted { dialogs.origin = trusted }
		navigation.allowed = state.navigations
	}

	/// Follows the navigations of `page` for the life of `model`, not a run's: the page and its navigations outlive a
	/// run, and a run started again misses none (Astra, review round 52).
	///
	/// Holds the model only while it tells it an event.
	private static func follow(_ page: WebPage, for model: PiWindowModel) -> Task<Void, Never> {
		Task { [weak model] in
			while !Task.isCancelled {
				do {
					for try await event in page.navigations {
						guard let model else { return }
						model.navigated(event)
					}
					return
				} catch WebPage.NavigationError.pageClosed {
					return
				} catch {
					guard let model else { return }
					model.failed(error)
				}
			}
		}
	}

	/// Tells the state of a navigation event of the page.
	private func navigated(_ event: WebPage.NavigationEvent) {
		switch event {
		case .startedProvisionalNavigation:
			// A reload waiting is the crashed document's: once another navigation started, its route (query and
			// fragment too) loads instead. WebKit starts no reload after a navigation stopped (measured: no request,
			// the page loading for good), and the history entry may change (Astra, review round 56).
			if case .reload(let origin, let fallback) = deferredLoad {
				deferredLoad = .load(origin: origin, route: route ?? fallback)
			}
			apply(.navigationStarted)
		case .committed:
			// The document before is gone, with its dialogs.
			dialogs.cancelOpen()
			// By the history's entry: `page.url` may be a load's not yet committed (Astra, review round 39).
			let document = address.map { PageNavigation.sameOrigin($0, state.origin) } ?? false
			apply(.committed(document: document, settled: true))
		case .finished:
			// The page's process ending reports one with no address first; `crashed` follows, and a document that said
			// `ready` meanwhile must not be shown (measured, review round 38).
			guard page.url != nil else { break }
			// A load's end may come after the next navigation started: settled only if WebKit loads nothing more.
			apply(.navigationEnded(settled: !page.isLoading))
		case .receivedServerRedirect:
			break
		@unknown default:
			break
		}
	}

	/// Tells the state how a bridge script ended; a failure while the web view has no address is the page's process's
	/// end, which `crashed` tells (WebKit clears the address before it fails the scripts).
	private func scriptEnded(_ outcome: BridgeOutbox.ScriptOutcome) {
		switch outcome {
		case .delivered: apply(.delivered)
		case .failed where page.url == nil: break
		case .failed: apply(.scriptFailed)
		}
	}

	/// Tells the state of a navigation's failure.
	private func failed(_ error: any Error) {
		switch error {
		case WebPage.NavigationError.webContentProcessTerminated:
			// A sign-in's load ends with its process; a page's document is gone, not shown (a `ready` it said during a
			// navigation would show it: Astra, review round 37).
			if state.isSigningIn { apply(.navigationEnded(settled: !page.isLoading)) }
			apply(.crashed)
		case WebPage.NavigationError.failedProvisionalNavigation(let cause):
			navigationFailed(lost: Self.unreachable(cause))
		default:
			// A load that failed after its commit: WebPage throws the URL error itself then. The document it cut off
			// may never say `ready`.
			if Self.unreachable(error) { apply(.cutOff) }
			navigationFailed(lost: false)
		}
	}

	/// A navigation failed: it ended, settled unless another one is under way; then the Pi is `lost` if the load could
	/// not reach it (`lost`), or the state lost it.
	private func navigationFailed(lost: Bool) {
		apply(.navigationEnded(settled: !page.isLoading))
		if lost || state.lostThePi { apply(.lost(route: route)) }
		// A load that waited for this navigation, still asked for: it committed nothing.
		if let deferredLoad, pending != nil, case .loading = state, !page.isLoading { start(deferredLoad) }
	}

	/// Whether a failed load means the Pi is gone: it could not be reached, as the Windows app's `Unreachable` (not a
	/// load the page or the app cancelled, not a load the Pi answered, a redirect loop included).
	private static func unreachable(_ error: any Error) -> Bool {
		let error = error as NSError
		return error.domain == NSURLErrorDomain && Self.unreachableCodes.contains(error.code)
	}

	private static let unreachableCodes: Set<Int> = [
		NSURLErrorCannotConnectToHost, NSURLErrorNetworkConnectionLost, NSURLErrorNotConnectedToInternet,
		NSURLErrorCannotFindHost, NSURLErrorDNSLookupFailed, NSURLErrorTimedOut,
	]

	private func received(_ message: PageMessage) {
		switch message {
		case .hello(let preference):
			// A document's bridge starts: what the one before offered or was asked goes with it.
			fileDrag.reset()
			follow(preference)
			apply(.hello)
		case .foreignHello: apply(.foreignHello)
		case .appearance(let preference): follow(preference)
		case .bye:
			fileDrag.reset()
			apply(.bye)
		case .ready(let sequence): apply(.ready(sequence: sequence))
		case .pointer(let sequence, let ask, let control):
			if state.takesAnswers(sequence) { drag?.take(PointerAnswer(ask: ask, control: control)) }
		case .signedOut(let sequence): apply(.signedOut(sequence: sequence))
		case .route: followHistory()
		case .drag(let files): if state.isShown { fileDrag.offered(files) }
		case .download(let ask, let url): fileDrag.answered(ask: ask, url: url)
		}
	}

	/// Follows the page's light or dark preference with the window and its cover: `system` follows macOS, a scheme the
	/// page forces is forced.
	///
	/// The preference, not the scheme it resolves to: a page that follows the system follows the window's look, which
	/// then never loops back into it (ERNDL-1474, section 4, the host's rule 6).
	private func follow(_ preference: Appearance) {
		appearance = preference
		window?.appearance = Self.look(of: preference)
	}

	/// The window's look for the page's preference: none of its own for `system`.
	static func look(of preference: Appearance) -> NSAppearance? {
		switch preference {
		case .system: nil
		case .light: NSAppearance(named: .aqua)
		case .dark: NSAppearance(named: .darkAqua)
		}
	}

	/// Follows whether the page is on screen: the window's drag gets the titlebar area while it is, and none while it
	/// is covered (no page answers about the pointer then, and the window drags as any: from the page's side, the
	/// pointer left the area); the keyboard is held from a covered page.
	///
	/// The page's dialogs come to the window only while a document of the signed-in Pi committed, shown or not (one may
	/// ask before it is `ready`); a sign-in drops the document before, whose dialogs are answered with cancel and none
	/// comes any more (Astra, review rounds 25 and 26: the document of a Pi that went away opened one over the cover).
	private func followCover() {
		drag?.area = state.isShown ? tracker.current?.titlebarArea ?? .zero : .zero
		keyboard?.follow(shown: state.isShown)
		switch state {
		case .shown: dialogs.window = window
		case .loading(let loading): dialogs.window = loading.document ? window : nil
		default: dialogs.window = nil
		}
	}
}
