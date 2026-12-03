// The window's model: the Pi it shows and the page showing it.
//
// It signs in: it asks the Pi's command channel for an owner link (again every second while no Pi answers: the app
// never starts one), redeems it itself (OwnerSignIn.swift; a link used up meanwhile is replaced by a fresh one) into
// the Pi's own data store (PiDataStore.swift), and loads the Pi's root once the window's safe areas are measured, so
// the app has values to answer the page's `hello` with. What the window shows is one explicit state
// (WindowState.swift), which the model moves with what happens and whose effects it runs (the app's `hello` sent
// through the bridge, HostBridge.swift): the page shows only once it said `ready` to the latest `hello` the app sent
// (the values with it are on screen); until then, and again for each new document (a reload, a page restored from the
// back-forward cache) and each page `hello` or `bye`, the window shows the cover in the page's background colour, so
// nothing flashes. The window and its cover follow the page's light or dark preference. When the page's process ends or
// the Pi goes away it signs in again, once at a time (a sign-in under way loads the root, which ends the document shown
// before): a Pi started again may have another port and another sign-in key. The Pi counts as gone only when a load
// could not reach it (no connection, the connection lost, no answer in time); a load that ended otherwise (the page's
// own redirect loop, an answer WebKit cannot show) ends that navigation only. The safe areas go to the page, the
// full-screen bar's forwarder on every change, and to the window's drag while the page is on screen; the pointer in the
// titlebar area goes from the window's drag to the page, the page's answers about it back to the drag. While the page
// is covered the web view does not keep the keyboard (PageKeyboard.swift).
import AppKit
import Observation
import OSLog
import WebKit

@MainActor
@Observable
final class PiWindowModel {
	/// What the window shows.
	private(set) var state = WindowState.signingIn
	/// How many runs started: only the latest changes the window. One given up (its view's task ended and another
	/// started) may still get an answer it asked for before, which belongs to no window any more.
	@ObservationIgnored private var runs = 0
	/// The run whose sign-in is under way, if any: a load failing meanwhile (one a run given up started, say) starts no
	/// second sign-in in that run; the one under way loads the root.
	@ObservationIgnored private var signingIn: Int?
	/// The run whose last sign-in has shown no page yet.
	@ObservationIgnored private var unshown: Int?
	/// The page's light or dark preference, as it said last.
	@ObservationIgnored private(set) var appearance = Appearance.system

	let page: WebPage
	/// The Pi's own data store, and its cookies.
	@ObservationIgnored private let store: WKWebsiteDataStore
	@ObservationIgnored private let cookies: WKHTTPCookieStore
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

	/// The data directory of the Pi the app shows: the user default `PiDataDirectory` (as `p3 --dir`), else the
	/// default Pi's, `~/.pi/p3/default`.
	static var dataDirectory: URL {
		if let path = UserDefaults.standard.string(forKey: "PiDataDirectory") {
			return URL(filePath: (path as NSString).expandingTildeInPath, directoryHint: .isDirectory)
		}
		return URL.homeDirectory.appending(path: ".pi/p3/default", directoryHint: .isDirectory)
	}

	/// The model of a window showing the Pi in `dataDirectory` (the one the app shows by default); a link to another
	/// site goes to `open` (the person's browser).
	init(dataDirectory: URL = PiWindowModel.dataDirectory, open: @escaping @MainActor (URL) -> Void = { NSWorkspace.shared.open($0) }) {
		// Resolved once, for the channel and the store alike: a link moved meanwhile cannot sign another Pi in here.
		let directory = piDataDirectory(dataDirectory)
		channel = CommandChannel(dataDirectory: directory)
		var configuration = WebPage.Configuration()
		store = WKWebsiteDataStore(forIdentifier: piDataStoreID(for: directory))
		configuration.websiteDataStore = store
		cookies = store.httpCookieStore
		bridge = HostBridge(configuration: &configuration)
		navigation = PageNavigation(open: open)
		page = WebPage(configuration: configuration, navigationDecider: navigation, dialogPresenter: dialogs)
		// In every configuration while the app is a developer's (`com.earendil.pi.dev`); the packaged app ties it to
		// its build configuration (ERNDL-1087).
		page.isInspectable = true
		bridge.page = page
		bridge.onMessage = { [weak self] message in self?.received(message) }
		tracker.onChange = { [weak self] areas in self?.measured(areas) }
	}

	/// The window is there: measure it, drag it, pass the full-screen bar's clicks on, until it closes.
	func attach(to window: NSWindow) {
		// The view that hands the window over may be moved into it again (SwiftUI re-hosting it): attached once.
		guard self.window !== window else { return }
		if self.window != nil { detach() }
		self.window = window
		// No window tabs until the app draws its own (ERNDL-1207): a tab bar grows the bar the titlebar area is measured
		// from, and its tabs would be the page's to answer for (Opus, review round 25). The app turns automatic tabbing
		// off before its first window (PiApp.swift: windows tabbed before their model is attached stay so, Opus, review
		// round 26); this window never joins one either.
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

	/// Signs in to the Pi and follows the page's navigations, as long as the window is open.
	func run() async {
		runs += 1
		let run = runs
		// A root this run signed in to but did not load is loaded by no other run (a measurement after it ended).
		defer { if run == runs, case .measuring = state { apply(.signInStarted) } }
		async let navigations: Void = followNavigations(run)
		await signIn(run)
		await navigations
	}

	/// Asks the command channel until a Pi answers and the web view is signed in with its owner link, then loads the
	/// Pi's root once the safe areas are measured. The document shown until then is trusted no more. Nothing while this
	/// run signs in already.
	private func signIn(_ run: Int) async {
		guard run == runs, signingIn != run else { return }
		signingIn = run
		defer { if signingIn == run { signingIn = nil } }
		apply(.signInStarted)
		bridge.origin = nil
		navigation.origin = nil
		dialogs.origin = nil
		// The Pi answered the last sign-in but its page never came (unreachable though the channel answers): asked
		// again after a pause, as a Pi that does not answer; at once, each try would spend an owner link (the Windows
		// app's review round 3).
		if unshown == run {
			apply(.noPi)
			try? await Task.sleep(for: .seconds(1))
			guard !Task.isCancelled, run == runs else { return }
		}
		var refused = false
		while !Task.isCancelled {
			do {
				let found = try await channel.connect()
				try await redeemOwnerLink(of: found, into: cookies)
				// A window closed, or a run given up, while the Pi answered loads nothing.
				guard !Task.isCancelled, run == runs else { return }
				bridge.origin = found.origin
				navigation.origin = found.origin
				dialogs.origin = found.origin
				unshown = run
				apply(.signedIn(root: found.origin, measured: tracker.current != nil))
				return
			} catch OwnerSignInError.refused where !refused {
				// The link was used up before the app redeemed it (someone asked for another): a fresh one after a
				// short pause. A p3 that refuses again is asked every second, as one that does not answer.
				refused = true
				try? await Task.sleep(for: .milliseconds(100))
			} catch {
				guard run == runs else { return }
				apply(.noPi)
				try? await Task.sleep(for: .seconds(1))
			}
		}
	}

	private func measured(_ areas: SafeAreas) {
		forwarder?.area = areas.titlebarArea
		// The values before the drag's area (`apply` follows the cover): the page's answers come from its new layout
		// (Opus, review round 28).
		bridge.update(areas)
		apply(.measured)
	}

	/// Moves the window's state with `event` and runs what that transition asks for.
	private func apply(_ event: WindowState.Event) {
		let (next, effects) = state.after(event)
		// Each new state in the system log, its debug line public: what scripts/measure.swift times, and what
		// whoever develops the app reads (`log stream --level info --predicate 'subsystem == "com.earendil.pi"'`).
		if next != state { Self.log.info("window: \(next.description, privacy: .public)") }
		state = next
		if state.isShown { unshown = nil }
		followCover()
		for effect in effects {
			switch effect {
			case .load(let root): _ = page.load(root)
			// None before the window was measured (the root loads only then; a hello owed meanwhile is sent then).
			case .hello: if let hello = bridge.hello() { apply(.said(hello: hello)) }
			case .askAgain: drag?.giveAgain()
			}
		}
	}

	/// Hides the page while a new document loads, until it is ready; signs in again when its process ended or the Pi
	/// went away.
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
						apply(.committed)
					case .receivedServerRedirect, .finished:
						break
					@unknown default:
						break
					}
				}
				return
			} catch WebPage.NavigationError.webContentProcessTerminated {
				await signIn(run)
			} catch WebPage.NavigationError.failedProvisionalNavigation(let error) where Self.unreachable(error) {
				await signIn(run)
			} catch WebPage.NavigationError.pageClosed {
				return
			} catch {
				// A load the page or the app cancelled (another navigation replaced it if WebKit is still loading), one
				// that reached the Pi but ended without a document (a redirect loop), or one that failed after its
				// commit: WebPage throws the URL error itself then (one before the commit is caught above), and the
				// document it cut off may never say `ready`.
				guard run == runs else { return }
				if Self.unreachable(error) { apply(.cutOff) }
				apply(.navigationEnded(replaced: page.isLoading))
				if !page.isLoading, state.lostThePi { await signIn(run) }
			}
		}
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
		case .loading(let loading): dialogs.window = loading.committed ? window : nil
		case .signingIn, .waitingForPi, .measuring: dialogs.window = nil
		}
	}
}
