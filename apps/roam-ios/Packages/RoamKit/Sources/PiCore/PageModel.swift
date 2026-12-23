// The window's model of its page: the window's table (WindowState.swift, ERNDL-1474's "The window's states" with
// ERNDL-1185's "Recovery") run over a view (`PageView`: the web view and the window around it; PiWindowModel.swift in
// the app, a stand-in in the tests), as the Windows app's `PageModel` runs it over `IPageView`. It takes what happens
// to the page (its navigations, as PageHost.swift derives them from WebKit's; the bridge's messages and scripts,
// through the outbox, BridgeOutbox.swift; the person's Reload, Sign in and Show anyway; the window's measurement),
// moves the table with it and runs the effects it returns: the ones done at once in `apply` (a load, the app's `hello`,
// the pointer given again), the ones that take time in the current run's task group, which brings their results back as
// events (with no run going on they are dropped, and a load waits: the next run starts a sign-in step over and the
// load). A result of a sign-in before, or of a run given up, belongs to no window any more and is dropped.
//
// So the model signs in (asks the Pi's connection, PiConnection.swift, for its origin, again while no Pi answers as the
// connection's `waiting` says: every second for a Pi of this Mac; for one through Radius after 5 s, twice as long each
// time up to a minute, only while someone can see the window, and at once, from 5 s again, as the person turns to it;
// checks the sign-in kept
// in the Pi's own data store, and redeems a sign-in link only when none is kept or the kept one is refused, by its turn
// among the Pi's windows, SignInGroup.swift), and loads the window's last known route (the route it last showed of the
// Pi, else its root) once the window's safe areas are measured, so the app has values to answer the page's `hello`
// with. The page shows only once it said `ready` to the latest `hello` the app sent; until then, and again for each new
// document and each page `hello` or `bye`, the view covers it. The bridge trusts the Pi the state names and speaks
// while the state does (`followBridge`); the view follows the state after each transition.
//
// How the model derives the table's events (beside the table, as it asks):
// - The page's navigations (PageHost.swift maps WebKit's): a provisional start is `navigationStarted`; a commit is
//   `committed`, a document of the Pi if the history's current entry is on the state's origin (the address WebKit names
//   may be a load's not yet committed), always settled (WebKit keeps one main-frame provisional navigation, and a
//   commit is that one's); a finish is `navigationEnded`, settled unless WebKit is still loading (its end may come
//   after the next navigation started), and nothing when the web view has no address (the page's process ended: WebKit
//   reports that first).
// - A navigation's failure: a load that failed after its commit and could not reach the Pi is `cutOff` first; then
//   `navigationEnded`, settled unless WebKit is still loading (another navigation replaced it). Then the Pi is `lost`
//   when a load before its commit could not reach it (no connection, the connection lost, no answer in time), or when
//   the state lost it (`lostThePi`). A load that ended otherwise (the page's own redirect loop, an answer WebKit cannot
//   show) ends that navigation only.
// - The page's web content process ended is `crashed`; while signing in it first ends the navigation under way, as a
//   failure does, so a sign-in step reaches its failure through that end or its script's. A page's document is gone,
//   not shown: no `navigationEnded` then.
// - `route` (in `lost` and `signInStarted`) is the address of the Pi's document the web view shows, path, query and
//   fragment: its history's current entry's, not a load's not yet committed.
// - The bridge's scripts: the latest `hello` that ran, or can no longer fail (the bridge fell silent with it on its
//   way, or said none), is `delivered`; a script sent since the latest `hello` that failed is `scriptFailed`, unless
//   the web view has no address then: the page's process ended, which is `crashed` alone. WebKit fails the scripts
//   under way, and any sent until a new process starts, before it reports the end: taken as `scriptFailed`, a covered
//   page's script and its fresh `hello` gave the fallback `notReady` before the crash could reload the page.
// - The page's bridge: `hello`, a `hello` in another version, `bye`, `ready` and `signedOut` (a page with no sign-in,
//   to the capability `signIn`) are the table's events of those names. The page's answers about the pointer go to the
//   view only while they count (`takesAnswers`: the current document's, by the values' number), a shown page's `drag`
//   and its answers to the app's asks for a file's address to the view's drag of files, which a `hello` or `bye` starts
//   over.
// - A navigation of the main frame that the Pi's connection says lost the Pi (`PiConnection.loss`: a Radius Pi's origin
//   sending a page whose view cookie expired to the gateway's `/pi/forward`) is `lost`, at the route it names, else
//   the page's; the decider cancels it (PageNavigation.swift).
// - `slow`: 8 s after the window entered `loading`, while it stays there.
//
// For the run's life the connection keeps the Pi's access up (`keepUp`: a Radius Pi's view cookie renewed), a child of
// the run's task group, given up with the run.
// - SwiftUI starting the window's task again (`run`) is `runStarted`: the run before is given up, with its effects, and
//   the window picks up where it is.
// - The person's Reload (on the fallback or a slow cover) and Sign in (on a signed-out one) are `signInStarted`, Show
//   anyway is `showAnyway`. View › Reload (⌘R) does what the state says (`WindowState.reload`): on a page shown,
//   WebKit's reload in place, whose navigation the model follows as any; under the cover, the cover's Reload; while
//   the window waits for the Pi, asking it at once.

import Foundation
import OSLog
import Observation

/// What the window's model asks of the web view showing its page and of the window around it.
@MainActor
public protocol PageView: AnyObject, PageSignIn.Evaluator {
	/// The address of the document the web view shows, moves inside it included: its history's current entry's.
	///
	/// Not the address WebKit names, which is already a load's not yet committed; none once the page's process ended.
	var address: URL? { get }
	/// Whether the web view has an address: none once the page's process ended (WebKit clears it first).
	var hasAddress: Bool { get }
	/// Whether WebKit is loading.
	var isLoading: Bool { get }
	/// Whether the window's safe areas are measured.
	var isMeasured: Bool { get }

	/// Loads `request` in the web view.
	func load(_ request: URLRequest)
	/// Reloads the document there.
	func reload()
	/// Follows `state`, the one the window moved to (`changed`: another than before): what the dialogs and the
	/// navigations trust, the cover, where Back and Forward go.
	func show(_ state: WindowState, changed: Bool)
	/// Gives the page the pointer again, forgetting its answers.
	func giveAgain()
	/// Takes the page's answer about the pointer, one that counts.
	func take(_ answer: PointerAnswer)
	/// Follows the page's light or dark preference.
	func follow(_ preference: Appearance)
	/// Tells the window's drag of files what the page said of it.
	func follow(_ fileDrag: FileDragChange)
	/// Finds again where Back and Forward go: the page's history moved.
	func historyMoved()
	/// The Pi stopped answering: the window asks its directory of Pis anew.
	func piStoppedAnswering()
}

/// What the page said of the files a drag carries out of it (FileDrag.swift).
public enum FileDragChange: Equatable {
	/// The document's bridge started or ended: what it offered or was asked goes with it.
	case reset
	/// A shown page offers `files` for the drag it starts now.
	case offered([DraggedFile])
	/// The page's answer to the app's ask numbered `ask` for a file's address, or none.
	case answered(ask: Int, url: String?)
}

/// How a navigation of the page failed, as WebKit tells it.
public enum PageFailure {
	/// The page's web content process ended.
	case processEnded
	/// A load failed before its commit, with `error`.
	case beforeCommit(any Error)
	/// A load failed after its commit, with `error`.
	case afterCommit(any Error)
}

/// The window's model of its page: the window's table run over its view.
@MainActor
@Observable
public final class PageModel: SignInGroup.Member {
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
	/// How many waits for the Pi began: only the latest one's second counts.
	@ObservationIgnored private var waits = 0
	/// Whether the Pi answered since the window last began to wait for it, or the window opened: the next wait asks the
	/// directory anew.
	@ObservationIgnored private var answered = true
	/// A load asked while no run went on, for the next run.
	@ObservationIgnored private var deferredLoad: WindowState.Effect?
	/// The latest route the window knew of its Pi's page while the page shows none: the one the page showed last, as
	/// its address changed (also within a document), or the one the table recorded since (a sign-in started, the Pi
	/// lost), whichever came last.
	@ObservationIgnored private var lastRoute: String?
	/// Whether the window counts among its Pi's windows signing in (`SignInGroup.join`).
	@ObservationIgnored private var signing = false

	/// This window's own post under way: a run started again waits for it, so the sign-in the Pi gives is kept in its
	/// document, not for another window's.
	@ObservationIgnored var post: Task<Redemption, Never>?
	/// The Pi's data store's identifier: its windows share one sign-in in flight by it.
	@ObservationIgnored let storeID: UUID
	/// How the window reaches its Pi.
	@ObservationIgnored let connection: any PiConnection
	/// The app's messages to the page.
	@ObservationIgnored private let outbox: BridgeOutbox
	/// The web view and the window, held weakly: they hold this model.
	///
	/// The one rule for a view that went (the window closed, its page released): what the page still tells (its
	/// navigations, its bridge's messages, a script's end) changes nothing, and the turn's steps fail.
	@ObservationIgnored private weak var view: (any PageView)?
	/// The clock the waits for the Pi run on.
	@ObservationIgnored private let clock: any Clock<Duration>
	/// The next wait for the Pi, while the connection backs off (`PiWait.backingOff`); none: its first.
	@ObservationIgnored private var backoff: Duration?
	/// Whether someone can see the window (the app active, the window not minimized): a connection that backs off asks
	/// nothing while no one can.
	@ObservationIgnored private(set) var watched = true

	isolated deinit {
		if signing { SignInGroup.leave(storeID) }
	}

	/// The model of a page whose window starts as `machine` (a window just opened: `connecting`, its route the one the
	/// window last showed of the Pi), reached through `connection`, its data store's identifier `storeID`, speaking to
	/// the page through `outbox`, waiting for the Pi on `clock`.
	init(
		_ machine: WindowMachine, connection: any PiConnection, storeID: UUID, outbox: BridgeOutbox,
		clock: any Clock<Duration> = ContinuousClock()
	) {
		self.machine = machine
		self.connection = connection
		self.storeID = storeID
		self.outbox = outbox
		self.clock = clock
		outbox.onScript = { [weak self] outcome in self?.scriptEnded(outcome) }
		// The bridge trusts and speaks as the state it starts in says; no `hello` is on its way yet.
		_ = followBridge(machine.state)
	}

	/// Gives the model its view, which it follows from now on.
	public func attach(_ view: any PageView) {
		self.view = view
	}

	/// What the window shows.
	public var state: WindowState { machine.state }

	/// Signs in to the Pi and runs the state's effects as long as the window is open (the page's navigations are taken
	/// for the model's life); one run at a time, the one before given up.
	///
	/// A run started again (SwiftUI's task) picks the window up as it is: the page, the signed-out cover and the
	/// fallback stay; a sign-in step whose effect the run before took with it starts over, once this window's owner
	/// link post under way ended (its sign-in kept in its document, not spent); a window still measuring loads its
	/// route once it is measured.
	public func run() async {
		// A task SwiftUI gave up before it began starts nothing.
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
		// Given up or replaced while it waited: the run after it picks the window up.
		guard !Task.isCancelled, run == runs else { return }
		apply(.runStarted)
		let deferred = deferredLoad
		deferredLoad = nil
		switch state {
		case .loading:
			// The run before took its timer with it: what is left of the 8 s counts on.
			pending?.yield(.slow(loading: loadings, at: slowAt, run: runs))
			// A load asked while no run went on (a crash's reload, say): started now, unless a navigation is under way:
			// its commit drops the load, its failure starts it; one that never ends leaves it to the 8 s cover's
			// Reload.
			if let deferred {
				if view?.isLoading == true { deferredLoad = deferred } else { start(deferred) }
			}
		case .measuring where view?.isMeasured == true:
			// Measured while no run went on: the route loads now.
			apply(.measured)
		default:
			break
		}
		// The effects are the run's children: given up with it, their results dropped; so is what keeps the Pi's
		// access up.
		await withDiscardingTaskGroup { group in
			group.addTask { await self.keepUp() }
			for await effect in effects {
				group.addTask { await self.perform(effect) }
			}
			group.cancelAll()
		}
	}

	// MARK: - The person and the window

	/// The person's Reload (on the fallback or a slow cover) or Sign in (on a signed-out one): a sign-in with the kept
	/// sign-in, then the page's route.
	public func signIn() {
		apply(.signInStarted(route: route))
	}

	/// The person's Reload from the View menu or ⌘R, as the state says: the page reloaded in place, the cover's Reload
	/// or the Pi asked at once; nothing while signed out or signing in.
	public func reload() {
		switch state.reload {
		case .inPlace: view?.reload()
		case .signIn: signIn()
		case .askAgain: askAgain()
		case nil: break
		}
	}

	/// The cover's Reload of a Pi that does not answer, while the window waits for it: the Pi is asked at once.
	///
	/// Not once the wait is over: the wait it ends counts no more; with no run going on there is no wait.
	public func askAgain() {
		guard case .waitingForPi = state, pending != nil else { return }
		apply(.waited)
	}

	/// The person turned to the window (it became key, or the app active): a connection that backs off waits from its
	/// first wait again, and the Pi is asked at once while the window waits for it.
	public func attended() {
		guard case .backingOff = connection.waiting else { return }
		backoff = nil
		askAgain()
	}

	/// Whether someone can see the window (`watched`: the app active, the window not minimized): a connection that
	/// backs off asks nothing while no one can, and once someone can again, as `attended`.
	public func follow(watched: Bool) {
		guard watched != self.watched else { return }
		self.watched = watched
		if watched { attended() }
	}

	/// The person's Show anyway: the page there, without the bridge until its next `hello` or a commit.
	public func showAnyway() {
		apply(.showAnyway)
	}

	/// The person's Home: the page shows the Pi's root in a new history entry, without a reload, while it is shown.
	public func goHome() {
		guard state.isShown else { return }
		outbox.sendNavigate(to: "/")
	}

	/// The window's safe areas were measured as `areas`: the page gets them (also with no run going on), and a window
	/// measuring loads its route.
	///
	/// No run, no route loaded (a closed window's late measurement): the next run loads it.
	public func measured(_ areas: SafeAreas) {
		outbox.update(areas)
		if case .measuring = state, pending == nil { return }
		apply(.measured)
	}

	// MARK: - The page

	/// A navigation of the main frame started.
	public func navigationStarted() {
		guard view != nil else { return }
		// A reload waiting is the crashed document's: once another navigation started, its route (query and fragment
		// too) loads instead. WebKit starts no reload after a navigation stopped (measured: no request, the page
		// loading for good), and the history entry may change.
		if case .reload(let origin, let fallback) = deferredLoad {
			deferredLoad = .load(origin: origin, route: route ?? fallback)
		}
		apply(.navigationStarted)
	}

	/// A new document committed.
	public func committed() {
		guard let view else { return }
		// By the history's entry: the address WebKit names may be a load's not yet committed.
		let document = view.address.map { PageRoute.sameOrigin($0, state.origin) } ?? false
		apply(.committed(document: document, settled: true))
	}

	/// A navigation finished.
	public func finished() {
		// The page's process ending reports one with no address first; `crashed` follows, and a document that said
		// `ready` meanwhile must not be shown (measured).
		guard let view, view.hasAddress else { return }
		// A load's end may come after the next navigation started: settled only if WebKit loads nothing more.
		apply(.navigationEnded(settled: !view.isLoading))
	}

	/// A navigation of the main frame to `url` is about to start: whether the Pi's connection says it lost the Pi
	/// (`PiConnection.loss`), which the window then takes as `lost`, at the route it names, else the page's.
	public func losesThePi(at url: URL) -> Bool {
		guard view != nil, let origin = state.origin, let loss = connection.loss(at: url, from: origin) else {
			return false
		}
		apply(.lost(route: loss.route ?? route))
		return true
	}

	/// A navigation failed (`failure`).
	public func failed(_ failure: PageFailure) {
		guard let view else { return }
		switch failure {
		case .processEnded:
			// A sign-in's load ends with its process; a page's document is gone, not shown (a `ready` it said during a
			// navigation would show it).
			if state.isSigningIn { apply(.navigationEnded(settled: !view.isLoading)) }
			apply(.crashed)
		case .beforeCommit(let error):
			navigationFailed(lost: Self.unreachable(error))
		case .afterCommit(let error):
			// The document it cut off may never say `ready`.
			if Self.unreachable(error) { apply(.cutOff) }
			navigationFailed(lost: false)
		}
	}

	/// The page's address changed (also within a document): its route is the latest the window knew, and the history
	/// may have moved.
	public func addressChanged() {
		guard let view else { return }
		if let route { lastRoute = route }
		view.historyMoved()
	}

	/// Takes a message of the page's bridge (from the main frame on the Pi's origin only, HostBridge.swift).
	public func take(_ message: PageMessage) {
		guard let view else { return }
		switch message {
		case .hello(let preference):
			// A document's bridge starts: what the one before offered or was asked goes with it.
			view.follow(.reset)
			view.follow(preference)
			apply(.hello)
		case .foreignHello: apply(.foreignHello)
		case .appearance(let preference): view.follow(preference)
		case .bye:
			view.follow(.reset)
			apply(.bye)
		case .ready(let sequence): apply(.ready(sequence: sequence))
		case .pointer(let sequence, let ask, let control):
			if state.takesAnswers(sequence) { view.take(PointerAnswer(ask: ask, control: control)) }
		case .signedOut(let sequence): apply(.signedOut(sequence: sequence))
		case .route: view.historyMoved()
		case .drag(let files): if state.isShown { view.follow(.offered(files)) }
		case .download(let ask, let url): view.follow(.answered(ask: ask, url: url))
		}
	}

	/// The route the window shows of its Pi, for the window to load again when it comes back to it: the page's, else
	/// the latest it knew (`lastRoute`), else the one it was made with.
	public var shownRoute: String? { route ?? lastRoute ?? machine.route }

	/// The page's route, if the web view holds a page of the Pi the state names.
	private var route: String? {
		guard let url = view?.address, PageRoute.sameOrigin(url, state.origin) else { return nil }
		return PageRoute.route(of: url)
	}

	/// Tells the state how a bridge script ended; a failure while the web view has no address is the page's process's
	/// end, which `crashed` tells (WebKit clears the address before it fails the scripts).
	private func scriptEnded(_ outcome: BridgeOutbox.ScriptOutcome) {
		guard let view else { return }
		switch outcome {
		case .delivered: apply(.delivered)
		case .failed where !view.hasAddress: break
		case .failed: apply(.scriptFailed)
		}
	}

	/// A navigation failed: it ended, settled unless another one is under way; then the Pi is `lost` if the load could
	/// not reach it (`lost`), or the state lost it.
	private func navigationFailed(lost: Bool) {
		apply(.navigationEnded(settled: view?.isLoading != true))
		if lost || state.lostThePi { apply(.lost(route: route)) }
		// A load that waited for this navigation, still asked for: it committed nothing.
		if let deferredLoad, pending != nil, case .loading = state, view?.isLoading != true { start(deferredLoad) }
	}

	/// Whether a failed load means the Pi is gone: it could not be reached, as the Windows app's `Unreachable` (not a
	/// load the page or the app cancelled, not a load the Pi answered, a redirect loop included).
	private static func unreachable(_ error: any Error) -> Bool {
		let error = error as NSError
		return error.domain == NSURLErrorDomain && unreachableCodes.contains(error.code)
	}

	private static let unreachableCodes: Set<Int> = [
		NSURLErrorCannotConnectToHost, NSURLErrorNetworkConnectionLost, NSURLErrorNotConnectedToInternet,
		NSURLErrorCannotFindHost, NSURLErrorDNSLookupFailed, NSURLErrorTimedOut,
	]

	// MARK: - The table

	/// Moves the window's state with `event` and runs what that transition asks for.
	///
	/// Internal for the shared traces (ConformanceTests.swift), which feed the table's events as the model derives
	/// them and compare the effects.
	///
	/// - Returns: The effects the transition asked for, run (not those of the events they led to).
	@discardableResult func apply(_ event: WindowState.Event) -> [WindowState.Effect] {
		let before = state
		var next = machine
		var effects = next.take(event)
		// Within this transition: a `hello` on its way as the bridge falls silent can no longer fail, and is delivered
		// before anything follows the state.
		let silenced = followBridge(next.state)
		if silenced { effects += next.take(.delivered) }
		// Each new state in the system log (Logger.swift), for whoever develops the app
		// (`xcrun simctl spawn booted log stream --level info --predicate 'process == "Pi Roam Dev"'`).
		if next.state != before { Logger.window.info("window: \(next.state.description, privacy: .public)") }
		// A load waiting for the next run is for the document it was asked about: a commit since is another's.
		if case .committed = event { deferredLoad = nil }
		// The Pi answered: a wait for it after this starts from the connection's first again.
		if case .connected = event { backoff = nil }
		// A sign-in starts (also the run's): the results of the effects before belong to no window any more.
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
		view?.show(state, changed: state != before)
		for effect in effects {
			execute(effect)
		}
		return effects
	}

	/// Runs `effect` of the transition just made: at once, or in the current run's task group.
	private func execute(_ effect: WindowState.Effect) {
		switch effect {
		case .open, .load, .reload:
			// With no run going on (the window gone, its model still held) a load waits for the next run; a sign-in's
			// starts over then anyway.
			if pending == nil { deferredLoad = effect } else { start(effect) }
		// `said` with its number, or `delivered` for one the app did not say (silent, or not measured yet: the route
		// loads only then, and a `hello` owed meanwhile goes then): nothing said can fail, and a retry waiting for it
		// would otherwise keep asking.
		case .hello: apply(outbox.sendHello().map { .said(hello: $0) } ?? .delivered)
		case .giveAgain: view?.giveAgain()
		case .wait:
			waits += 1
			pending?.yield(.wait(wait: waits, after: nextWait(), signIn: signIns, run: runs))
		case .ask, .check:
			pending?.yield(.effect(effect, signIn: signIns, run: runs))
		// Outside the run's tasks: a window waiting for another's post holds nothing (SignInGroup.swift).
		case .redeem(let origin):
			if pending != nil { SignInGroup.takeTurn(self, to: origin, SignInGroup.Ticket(signIn: signIns, run: runs)) }
		}
	}

	/// Has the bridge trust what `state` names, and nothing else, and speak while `state` does (silent while shown
	/// anyway and while signed out): whether a `hello` was on its way as it fell silent.
	///
	/// The bridge's origin is set here only (HostBridge.swift reads it), and only when it changes: each setting is a
	/// sign-in anew, which drops the bridge's messages on their way.
	private func followBridge(_ state: WindowState) -> Bool {
		let trusted = state.trustedOrigin.flatMap(Origin.init)
		if outbox.origin != trusted { outbox.origin = trusted }
		guard state.speaksBridge else { return outbox.fallSilent() }
		outbox.speak()
		return false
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
			view?.piStoppedAnswering()
		case (_, let now) where now.origin != nil:
			answered = true
		default:
			break
		}
	}

	/// Counts the window among its Pi's windows signing in while it does (`signing`), else no more.
	private func follow(signing: Bool) {
		guard signing != self.signing else { return }
		self.signing = signing
		if signing { SignInGroup.join(storeID) } else { SignInGroup.leave(storeID) }
	}

	/// Starts the load `effect` asks for, instead of any load waiting.
	private func start(_ effect: WindowState.Effect) {
		deferredLoad = nil
		switch effect {
		case .open(let origin):
			view?.load(
				URLRequest(
					url: PageRoute.signInDocument(on: origin),
					timeoutInterval: PageSignIn.timeout / .seconds(1)))
		case .load(let origin, let route):
			view?.load(URLRequest(url: PageRoute.address(of: route, on: origin)))
		case .reload(let origin, let route):
			// The current address only if it is one of the Pi's pages: after a crash before the route's document
			// committed it is still the sign-in's, whose load the decider cancels now.
			if let url = view?.address, PageRoute.isPage(url, of: origin) {
				view?.reload()
			} else {
				view?.load(URLRequest(url: PageRoute.address(of: route, on: origin)))
			}
		default:
			break
		}
	}

	// MARK: - The effects that take time

	/// What the current run's task group runs: an effect that takes time and the sign-in that asked for it, the
	/// wait for the Pi numbered `wait`, `after` long, or the 8 s of the window's `loading` numbered `loading`.
	private enum Pending {
		case effect(WindowState.Effect, signIn: Int, run: Int)
		case wait(wait: Int, after: Duration, signIn: Int, run: Int)
		case slow(loading: Int, at: ContinuousClock.Instant, run: Int)
	}

	/// How long a page may take to say `ready` before the cover offers Reload and Show anyway (as Radius).
	static let slowAfter = Duration.seconds(8)

	/// Runs `pending` and applies its result, if it still counts.
	private func perform(_ pending: Pending) async {
		switch pending {
		case .effect(let effect, let signIn, let run):
			// A sign-in anew gave up this one: its effects neither start nor count (a link redeemed for nothing would
			// use up another window's); nor do a run's after another replaced it.
			guard !Task.isCancelled, signIn == signIns, run == runs, let event = await result(of: effect),
				!Task.isCancelled, signIn == signIns, run == runs
			else { return }
			apply(event)
		case .wait(let wait, let after, let signIn, let run):
			guard (try? await clock.sleep(for: after)) != nil, wait == waits, signIn == signIns, run == runs,
				!pausesWaits
			else { return }
			apply(.waited)
		case .slow(let loading, let at, let run):
			// A run replaced keeps no timer; the next one schedules what is left of it.
			guard (try? await Task.sleep(until: at)) != nil, loading == loadings, run == runs else { return }
			apply(.slow)
		}
	}

	/// Keeps the Pi's access up through its connection, until the run ends.
	private func keepUp() async {
		await connection.keepUp()
	}

	/// How long the next wait for the Pi is, as the connection waits.
	///
	/// A connection that backs off waits twice as long the next time, up to its cap.
	private func nextWait() -> Duration {
		switch connection.waiting {
		case .every(let interval):
			return interval
		case .backingOff(let first, let cap):
			let wait = backoff ?? first
			backoff = min(wait * 2, cap)
			return wait
		}
	}

	/// Whether the waits for the Pi pause: no one can see the window, and its connection backs off.
	///
	/// A wait that ends while they pause asks nothing; the person seeing the window again asks at once (`follow(watched:)`).
	private var pausesWaits: Bool {
		guard case .backingOff = connection.waiting else { return false }
		return !watched
	}

	/// What `effect` brings back, if anything.
	private func result(of effect: WindowState.Effect) async -> WindowState.Event? {
		switch effect {
		case .ask:
			(try? await connection.origin()).map { .connected(origin: $0) } ?? .noPi
		case .check(let origin):
			// No page, no check: a view that went changes nothing.
			if let page = signInPage {
				.checked(checked(await PageSignIn.checkKept(on: origin, in: page)))
			} else {
				nil
			}
		// The wait is `Pending.wait`'s, numbered, the redeem the window's turn's; the rest are done at once.
		case .wait, .redeem, .open, .load, .reload, .hello, .giveAgain:
			nil
		}
	}

	/// The `check` script's finding, as the state takes it.
	private func checked(_ kept: KeptSignIn) -> WindowState.Checked {
		switch kept {
		case .valid: .valid(measured: view?.isMeasured == true)
		case .none: .none
		case .refused: .refused
		case .failed: .failed
		}
	}

	// MARK: - The window's turn among the Pi's windows signing in

	/// The page whose document of `/_pi-roam/signed-in` the window's turn signs in: the view, while it is there.
	var signInPage: (any PageSignIn.Evaluator)? { view }

	/// Whether the sign-in `ticket` names still counts: no sign-in anew, a run going on.
	func counts(_ ticket: SignInGroup.Ticket) -> Bool {
		ticket.signIn == signIns && ticket.run == runs && pending != nil
	}

	/// Applies how the sign-in `ticket` names redeemed, if it still counts.
	func redeemed(_ outcome: SignInGroup.Outcome, _ ticket: SignInGroup.Ticket) {
		guard counts(ticket) else { return }
		// Measured as the result is applied: a measurement while redeeming went to no state.
		switch outcome {
		case .kept: apply(.redeemed(.kept(measured: view?.isMeasured == true)))
		case .refused: apply(.redeemed(.refused))
		case .failed: apply(.redeemed(.failed))
		}
	}
}
