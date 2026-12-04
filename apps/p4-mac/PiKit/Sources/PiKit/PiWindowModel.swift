// The window's model: the Pi it shows and the page showing it.
//
// What the window shows is one explicit state machine (WindowState.swift, ERNDL-1474's "The window's states" with
// ERNDL-1185's "Recovery"), which the model moves with what happens and whose effects it runs: the ones done at once in
// `apply` (a load, the app's `hello` through the bridge, HostBridge.swift, the pointer given again), the ones that take
// time in the current run's task group, which brings their results back as events. A result of a sign-in before, or of
// a run given up, belongs to no window any more and is dropped. So the model signs in (asks the Pi's command channel
// for its origin, every second while no Pi answers: the app never starts one; checks the sign-in kept in the Pi's own
// data store, PiDataStore.swift, and redeems an owner link only when none is kept or the kept one is refused,
// PageSignIn.swift), and loads the window's last known route (the Pi's root when there is none) once the window's safe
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
// - `route` (in `lost`, `signInStarted` and `runStarted`) is the address of the Pi's document the web view shows, path,
//   query and fragment: its history's current entry's, not a load's not yet committed.
// - The bridge's scripts: the latest `hello` that ran, or can no longer fail (the bridge fell silent with it on its
//   way, or said none), is `delivered`; a script sent since the latest `hello` that failed is `scriptFailed`
//   (HostBridge.swift).
// - `slow`: 8 s after the window entered `loading`, while it stays there.
// - SwiftUI starting the window's task again (`run`) is `runStarted`: the run before is given up, with its effects.
// - The person's Reload (on the fallback or a slow cover) and Sign in (on a signed-out one) are `signInStarted`, Show
//   anyway is `showAnyway`.
// - The Pi's windows signing in at the same time redeem owner links one at a time, and a window whose turn comes
//   reuses a sign-in another kept meanwhile (SignInGroup.swift).
//
// Known limit: SwiftUI starting a window's task again while its owner link's post is under way loads a new sign-in
// document over the one whose script would keep the answer; the Pi's sign-in stays unused on `/me`, and the new run
// redeems another link (Astra, review round 40: ordering the new load after the post would hold every restart).
import AppKit
import Observation
import OSLog
import WebKit

@MainActor
@Observable
final class PiWindowModel {
	/// The window's table: its state, and what recovery reads.
	private(set) var machine = WindowMachine()
	/// How many runs started: only the latest follows the page's navigations.
	@ObservationIgnored private var runs = 0
	/// How many sign-ins started (each run starts one): an effect's result counts only in the sign-in that asked.
	@ObservationIgnored private var signIns = 0
	/// The current run's effects that take time, which its task group runs; none after it ended.
	@ObservationIgnored private var pending: AsyncStream<Pending>.Continuation?
	/// How many documents committed or ended with their process: a document's effect's result counts only while it is
	/// the current one.
	@ObservationIgnored private var documents = 0
	/// How many times the window entered `loading`: the 8 s count only for the latest.
	@ObservationIgnored private var loadings = 0
	/// The page's light or dark preference, as it said last.
	@ObservationIgnored private(set) var appearance = Appearance.system

	let page: WebPage
	/// The Pi's own data store.
	@ObservationIgnored private let store: WKWebsiteDataStore
	/// The Pi's data store's identifier: its windows redeem owner links one at a time by it.
	@ObservationIgnored private let storeID: UUID
	@ObservationIgnored private let channel: CommandChannel
	@ObservationIgnored private let bridge: HostBridge
	@ObservationIgnored private let navigation: PageNavigation
	@ObservationIgnored let dialogs = PageDialogs()
	@ObservationIgnored private let tracker = ChromeTracker()
	@ObservationIgnored private(set) var forwarder: FullScreenClickForwarder?
	@ObservationIgnored private(set) var drag: TitlebarDrag?
	@ObservationIgnored private(set) var keyboard: PageKeyboard?
	@ObservationIgnored private weak var window: NSWindow?
	@ObservationIgnored private var closing: NSObjectProtocol?

	private static let log = Logger(subsystem: "com.earendil.pi", category: "window")

	/// The data directory of the Pi the app shows: the user default `PiDataDirectory` (as `p4 --dir`), else the
	/// default Pi's, `~/.pi/p4/default`.
	static var dataDirectory: URL {
		if let path = UserDefaults.standard.string(forKey: "PiDataDirectory") {
			return URL(filePath: (path as NSString).expandingTildeInPath, directoryHint: .isDirectory)
		}
		return URL.homeDirectory.appending(path: ".pi/p4/default", directoryHint: .isDirectory)
	}

	/// The model of a window showing the Pi in `dataDirectory` (the one the app shows by default); a link to another
	/// site goes to `open` (the person's browser).
	init(dataDirectory: URL = PiWindowModel.dataDirectory, open: @escaping @MainActor (URL) -> Void = { NSWorkspace.shared.open($0) }) {
		// Resolved once, for the channel and the store alike: a link moved meanwhile cannot sign another Pi in here.
		let directory = piDataDirectory(dataDirectory)
		channel = CommandChannel(dataDirectory: directory)
		var configuration = WebPage.Configuration()
		storeID = piDataStoreID(for: directory)
		store = WKWebsiteDataStore(forIdentifier: storeID)
		configuration.websiteDataStore = store
		bridge = HostBridge(configuration: &configuration)
		navigation = PageNavigation(open: open)
		page = WebPage(configuration: configuration, navigationDecider: navigation, dialogPresenter: dialogs)
		// In every configuration while the app is a developer's (`com.earendil.pi.dev`); the packaged app ties it to
		// its build configuration (ERNDL-1087).
		page.isInspectable = true
		bridge.page = page
		bridge.onMessage = { [weak self] message in self?.received(message) }
		bridge.onScript = { [weak self] outcome in self?.apply(outcome == .delivered ? .delivered : .scriptFailed) }
		tracker.onChange = { [weak self] areas in self?.measured(areas) }
	}

	/// The window is there: measure it, drag it, pass the full-screen bar's clicks on, until it closes.
	func attach(to window: NSWindow) {
		// The view that hands the window over may be moved into it again (SwiftUI re-hosting it): attached once.
		guard self.window !== window else { return }
		if self.window != nil { detach() }
		self.window = window
		// No window tabs until the app draws its own (ERNDL-1207): a tab bar grows the bar the titlebar area is
		// measured from, and its tabs would be the page's to answer for (Opus, review round 25). The app turns
		// automatic tabbing off before its first window (PiApp.swift: windows tabbed before their model is attached
		// stay so, Opus, review round 26); this window never joins one either.
		window.tabbingMode = .disallowed
		window.appearance = Self.look(of: appearance)
		// The window keeps the system's background: one of its own (the page's colour) makes AppKit paint the bar's row
		// opaque over a full-screen window, also in the transparent mode (measured, 2026-11-28). The cover hides the
		// window until the page is ready.
		forwarder = FullScreenClickForwarder(window: window)
		drag = TitlebarDrag(window: window) { [bridge] point in bridge.pointer(point) }
		// The page's web view by its data store, the Pi's own.
		keyboard = PageKeyboard(window: window) { [store] in $0.configuration.websiteDataStore === store }
		// Its first measurement comes as a change (`measured`).
		tracker.attach(window)
		followCover()
		closing = NotificationCenter.default.addObserver(forName: NSWindow.willCloseNotification, object: window, queue: .main) {
			[weak self] _ in MainActor.assumeIsolated { self?.detach() }
		}
	}

	private func detach() {
		forwarder?.stop()
		drag?.stop()
		keyboard?.stop()
		// Dropped, not only stopped: an answer or a state change coming before the run ends reaches none of them
		// (Opus, review round 21), nor does a page's dialog come to the closed window (Astra, review round 22: a
		// fetch's `alert` after the close began a sheet on it).
		forwarder = nil
		drag = nil
		keyboard = nil
		dialogs.window = nil
		tracker.detach()
		if let closing { NotificationCenter.default.removeObserver(closing) }
		closing = nil
		window = nil
	}

	/// Signs in to the Pi and follows the page's navigations, running the state's effects, as long as the window is
	/// open; one run at a time, the one before given up.
	func run() async {
		runs += 1
		let run = runs
		let (effects, queue) = AsyncStream.makeStream(of: Pending.self)
		pending?.finish()
		pending = queue
		defer {
			queue.finish()
			if run == runs {
				pending = nil
				// A route this run signed in to but did not load is loaded by no other run (a measurement after it
				// ended): the next run signs in anew.
				if case .measuring = state { apply(.signInStarted(route: nil)) }
				// Closed, or its task given up: it signs in no more.
				follow(signing: false)
			}
		}
		apply(.runStarted(route: route))
		// The effects are the run's children: given up with it, their results dropped.
		await withDiscardingTaskGroup { group in
			group.addTask { await self.followNavigations(run) }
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

	/// The person's Show anyway: the page there, without the bridge until its next `hello` or a commit.
	func showAnyway() {
		apply(.showAnyway)
	}

	/// What the current run's task group runs: an effect that takes time and the sign-in that asked for it, or the
	/// 8 s of the window's `loading` numbered `loading`.
	private enum Pending {
		case effect(WindowState.Effect, signIn: Int, document: Int)
		case slow(loading: Int)
	}

	/// Runs `pending` and applies its result, if it still counts.
	private func perform(_ pending: Pending) async {
		switch pending {
		case .effect(let effect, let signIn, let document):
			// A sign-in anew gave up this one: its effects neither start nor count (a link redeemed for nothing would
			// use up another window's).
			guard !Task.isCancelled, signIn == signIns, let event = await result(of: effect, signIn), !Task.isCancelled,
				signIn == signIns
			else { return }
			// A document's sign-in counts only while it is the current one (Astra, review round 39: a replaced one's
			// signed out the next; as the Windows app's PageModel).
			if case .signedInPage = event, document != documents { return }
			apply(event)
		case .slow(let loading):
			guard (try? await Task.sleep(for: Self.slowAfter)) != nil, loading == loadings else { return }
			apply(.slow)
		}
	}

	/// How long a page may take to say `ready` before the cover offers Reload and Show anyway (as Radius).
	static let slowAfter = Duration.seconds(8)

	/// What `effect`, of the sign-in numbered `signIn`, brings back, if anything.
	private func result(of effect: WindowState.Effect, _ signIn: Int) async -> WindowState.Event? {
		switch effect {
		case .ask:
			(try? await channel.origin()).map { .connected(origin: $0) } ?? .noPi
		case .wait:
			(try? await Task.sleep(for: .seconds(1))).map { .waited }
		case .check(let origin):
			.checked(checked(await checkKeptSignIn(on: origin, in: page)))
		case .redeem(let origin):
			.redeemed(await redeemed(origin, signIn))
		case .checkSignedIn(let origin):
			await keepsSignIn(on: origin, in: page).map { .signedInPage($0) }
		case .open, .load, .reload, .hello, .giveAgain:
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

	/// Redeems a fresh owner link of `origin` in the page's document of `/_p4/signed-in`, for the sign-in numbered
	/// `signIn`, in its turn among the Pi's windows signing in (SignInGroup.swift): reusing a sign-in kept meanwhile.
	private func redeemed(_ origin: URL, _ signIn: Int) async -> WindowState.Redeemed {
		// Joined while signing in (`follow`): always there.
		guard let group else { return .failed }
		let turn = group.turn { [weak self] () -> Turn in await self?.redeemInTurn(origin, signIn, group) ?? .failed }
		let outcome = await withTaskCancellationHandler { await turn.value } onCancel: { turn.cancel() }
		// Measured as the result is applied: a measurement while redeeming went to no state (Astra, review round 38).
		switch outcome {
		case .kept: return .kept(measured: tracker.current != nil)
		case .refused: return .refused
		case .failed: return .failed
		}
	}

	/// The Pi's windows signing in with this one, while it does and a run does its steps.
	@ObservationIgnored private var group: SignInGroup?

	/// Joins the Pi's windows signing in while this one does (`signing`), else leaves them.
	private func follow(signing: Bool) {
		if signing, group == nil {
			group = SignInGroup.join(storeID)
		} else if !signing, let group {
			group.leave()
			self.group = nil
		}
	}

	/// What a window's turn did.
	private enum Turn {
		case kept, refused, failed
	}

	/// The window's turn: the sign-in its document keeps is reused while the Pi accepts it, then the one the group
	/// kept, once the Pi accepts it (a refused one is never written over this document's); only then is a fresh link
	/// asked for and posted, while the sign-in still counts. A failed check fails the turn. What it finds valid or
	/// keeps is the group's for the next turns.
	private func redeemInTurn(_ origin: URL, _ signIn: Int, _ group: SignInGroup) async -> Turn {
		guard !Task.isCancelled, signIn == signIns else { return .failed }
		let held: String?
		switch await checkKeptSignIn(on: origin, in: page) {
		case .valid(let token):
			group.kept = (origin, token)
			return .kept
		case .failed: return .failed
		case .none: held = nil
		case .refused(let token): held = token
		}
		if let kept = group.kept, kept.origin == origin {
			guard !Task.isCancelled, signIn == signIns else { return .failed }
			switch await checkSignIn(kept.token, on: origin, in: page) {
			case .valid: return await reuse(kept.token, over: held, origin, signIn, group)
			case .failed: return .failed
			case .none, .refused: if group.kept?.token == kept.token { group.kept = nil }
			}
		}
		guard !Task.isCancelled, signIn == signIns, let link = try? await channel.ownerLink(for: origin),
			!Task.isCancelled, signIn == signIns
		else { return .failed }
		// The post, once under way, ends: a window closed meanwhile still gives the group the sign-in the Pi gave.
		let page = page
		switch await Task(operation: { await redeem(link, on: origin, in: page) }).value {
		case .kept(let token):
			group.kept = (origin, token)
			return .kept
		case .refused: return .refused
		case .failed: return .failed
		}
	}

	/// Keeps `token`, the group's sign-in the Pi accepted, over what the document held (`over`), while the sign-in
	/// still counts: a turn given up meanwhile writes nothing (Astra, review round 41). Another one there by then is
	/// checked: a valid one is kept; else `token` is kept over it, at most a few times (another page may remove or
	/// refuse what it holds meanwhile: Opus and Astra, review round 42).
	private func reuse(_ token: String, over: String?, _ origin: URL, _ signIn: Int, _ group: SignInGroup) async -> Turn {
		var over = over
		for _ in 0..<Self.keepTries {
			guard !Task.isCancelled, signIn == signIns else { return .failed }
			switch await keep(token, over: over, on: origin, in: page) {
			case .kept: return .kept
			case .failed: return .failed
			case .other: break
			}
			guard !Task.isCancelled, signIn == signIns else { return .failed }
			switch await checkKeptSignIn(on: origin, in: page) {
			case .valid(let found):
				group.kept = (origin, found)
				return .kept
			case .failed: return .failed
			case .none: over = nil
			case .refused(let refused): over = refused
			}
		}
		return .failed
	}

	/// How many times a turn keeps a sign-in over a document's storage that changed under it.
	private static let keepTries = 3

	private func measured(_ areas: SafeAreas) {
		forwarder?.area = areas.titlebarArea
		// The values before the drag's area (`apply` follows the cover): the page's answers come from its new layout
		// (Opus, review round 28).
		bridge.update(areas)
		apply(.measured)
	}

	/// Moves the window's state with `event` and runs what that transition asks for.
	private func apply(_ event: WindowState.Event) {
		let before = state
		var next = machine
		let effects = next.take(event)
		// Each new state in the system log, its debug line public: what scripts/measure.swift times, and what
		// whoever develops the app reads (`log stream --level info --predicate 'subsystem == "com.earendil.pi"'`).
		if next.state != before { Self.log.info("window: \(next.state.description, privacy: .public)") }
		// A sign-in starts (also the run's): the results of the effects before belong to no window any more.
		// A document's effects count only while it is there: a commit replaces it, a crash ends it (Astra, review
		// round 40).
		switch event {
		case .committed, .crashed: documents += 1
		default: break
		}
		let runStarted = if case .runStarted = event { true } else { false }
		if runStarted || (!before.isSigningIn && next.state.isSigningIn) { signIns += 1 }
		machine = next
		// A sign-in only counts while a run does its steps.
		follow(signing: state.isSigningIn && pending != nil)
		switch (before, state) {
		case (.loading, _):
			break
		case (_, .loading):
			loadings += 1
			pending?.yield(.slow(loading: loadings))
		default:
			break
		}
		trust()
		followCover()
		for effect in effects {
			switch effect {
			case .open(let origin):
				_ = page.load(URLRequest(url: origin.appending(path: signedInPath), timeoutInterval: CommandChannel.timeout / .seconds(1)))
			case .load(let origin, let route): _ = page.load(Self.address(of: route, on: origin))
			case .reload(let origin, let route):
				// The current address only if it is one of the Pi's pages: after a crash before the route's document
				// committed it is still the sign-in's, whose load the decider cancels now.
				if let url = address, PageNavigation.sameOrigin(url, origin), Self.route(of: url) != nil {
					_ = page.reload()
				} else {
					_ = page.load(Self.address(of: route, on: origin))
				}
			// None before the window was measured (the route loads only then; a hello owed meanwhile is sent then).
			// One the silent bridge does not say cannot fail: it leaves no retry asking (Astra, review round 42).
			case .hello: apply(bridge.hello().map { .said(hello: $0) } ?? .delivered)
			case .giveAgain: drag?.giveAgain()
			case .ask, .wait, .check, .redeem, .checkSignedIn:
				pending?.yield(.effect(effect, signIn: signIns, document: documents))
			}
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

	/// The page's route, if the web view holds a page of the Pi the state names.
	private var route: String? {
		guard let url = address, PageNavigation.sameOrigin(url, state.origin) else { return nil }
		return Self.route(of: url)
	}

	/// The address of the document the web view shows, moves inside it included: its history's current entry's. Not
	/// `page.url`, which is already a load's not yet committed, and none once the page's process ended.
	private var address: URL? {
		page.backForwardList.currentItem?.url
	}

	/// Has the bridge, the dialogs and the navigation decider trust what the state names, and nothing else.
	private func trust() {
		let trusted = state.trustedOrigin
		// Set only when it changes: each setting drops the bridge's messages on their way (a sign-in anew).
		if bridge.origin != trusted { bridge.origin = trusted }
		bridge.speaks = state.speaksBridge
		if dialogs.origin != trusted { dialogs.origin = trusted }
		navigation.allowed = state.navigations
	}

	/// Tells the state of the page's navigations, until the run ends or the page closes.
	private func followNavigations(_ run: Int) async {
		while !Task.isCancelled {
			do {
				for try await event in page.navigations {
					guard run == runs else { return }
					switch event {
					case .startedProvisionalNavigation:
						apply(.navigationStarted)
					case .committed:
						// The document before is gone, with its dialogs.
						dialogs.cancelOpen()
						// By the history's entry: `page.url` may be a load's not yet committed (Astra, review round
						// 39).
						let document = address.map { PageNavigation.sameOrigin($0, state.origin) } ?? false
						apply(.committed(document: document, settled: true))
					case .finished:
						// The page's process ending reports one with no address first; `crashed` follows, and a
						// document that said `ready` meanwhile must not be shown (measured, review round 38).
						guard page.url != nil else { break }
						// A load's end may come after the next navigation started: settled only if WebKit loads nothing
						// more.
						apply(.navigationEnded(settled: !page.isLoading))
					case .receivedServerRedirect:
						break
					@unknown default:
						break
					}
				}
				return
			} catch WebPage.NavigationError.pageClosed {
				return
			} catch WebPage.NavigationError.webContentProcessTerminated {
				guard run == runs else { return }
				// A sign-in's load ends with its process; a page's document is gone, not shown (a `ready` it said
				// during a navigation would show it: Astra, review round 37).
				if state.isSigningIn { apply(.navigationEnded(settled: !page.isLoading)) }
				apply(.crashed)
			} catch WebPage.NavigationError.failedProvisionalNavigation(let error) {
				guard run == runs else { return }
				navigationFailed(lost: Self.unreachable(error))
			} catch {
				// A load that failed after its commit: WebPage throws the URL error itself then. The document it cut
				// off may never say `ready`.
				guard run == runs else { return }
				if Self.unreachable(error) { apply(.cutOff) }
				navigationFailed(lost: false)
			}
		}
	}

	/// A navigation failed: it ended, settled unless another one is under way; then the Pi is `lost` if the load could
	/// not reach it (`lost`), or the state lost it.
	private func navigationFailed(lost: Bool) {
		apply(.navigationEnded(settled: !page.isLoading))
		if lost || state.lostThePi { apply(.lost(route: route)) }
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
			follow(preference)
			apply(.hello)
		case .foreignHello: apply(.foreignHello)
		case .appearance(let preference): follow(preference)
		case .bye: apply(.bye)
		case .ready(let sequence): apply(.ready(sequence: sequence))
		case .pointer(let sequence, let ask, let control):
			if state.takesAnswers(sequence) { drag?.take(PointerAnswer(ask: ask, control: control)) }
		case .route: break
		}
	}

	/// Follows the page's light or dark preference with the window and its cover: `system` follows macOS, a scheme the
	/// page forces is forced. The preference, not the scheme it resolves to: a page that follows the system follows the
	/// window's look, which then never loops back into it (ERNDL-1474, section 4, the host's rule 6).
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
	/// pointer left the area); the keyboard is held from a covered page. The page's dialogs come to the window only
	/// while a document of the signed-in Pi committed, shown or not (one may ask before it is `ready`); a sign-in drops
	/// the document before, whose dialogs are answered with cancel and none comes any more (Astra, review rounds 25
	/// and 26: the document of a Pi that went away opened one over the cover).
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
