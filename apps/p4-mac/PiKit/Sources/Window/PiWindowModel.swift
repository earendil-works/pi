// The window's model: the Pi it shows and the page showing it. It composes the page's model (PageModel.swift: the
// window's table, run over this model as its view) and the page in WebKit (PageHost.swift), and follows the window
// around them.
//
// The page shows only once it said `ready` to the latest `hello` the app sent (the values with it are on screen); until
// then the window shows the cover in the page's background colour, so nothing flashes. The window and its cover follow
// the page's light or dark preference. The safe areas go to the page, the full-screen bar's forwarder on every change,
// and to the window's drag while the page is on screen; the pointer in the titlebar area goes from the window's drag to
// the page, the page's answers about it back to the drag. While the page is covered the web view does not keep the
// keyboard (PageKeyboard.swift). The window starts no Pi: the app's start is LocalPi.swift's, whose end ends the wait
// for the Pi at once; when the Pi stops answering, the window asks the app's directory of Pis anew. It tells the page's
// model who can see the window (the app active, the window not minimized) and when the person turns to it (the window
// becoming key, the app active): a Pi whose asks cost waits only while someone can (PiConnection.swift, `PiWait`).
//
// Back and Forward (PageHistory.swift) go to the page of the Pi right behind or ahead in WebKit's list (`step`, `go`),
// while the page is shown; found again at each change of the state, of the page's address, and at each `route` the
// page tells (the bridge's capability `route`: its history entry changed). The mouse's side buttons over the window go
// there too (SideButtons.swift); View › Reload is `PageModel.reload`. Home (`goHome`) has the page show the Pi's root
// through the bridge's `navigate`.
//
// The page's downloads go to the app's (Downloads.swift): the page's host finds its web view in the window as it takes
// one (Downloads.swift).

import AppKit
import Observation
import WebKit

@MainActor
@Observable
final class PiWindowModel {
	/// The page's model: the window's table and what it runs.
	let pageModel: PageModel
	/// The page in WebKit.
	@ObservationIgnored private let host: PageHost
	/// The page's light or dark preference, as it said last.
	@ObservationIgnored private(set) var appearance = Appearance.system
	/// The files a drag carries out of the page (the bridge's `fileDrag`).
	@ObservationIgnored private let fileDrag: FileDrag
	/// The pointer in the titlebar area as the page hears of it: one for the page's life, so its numbers never start
	/// again (the window's drag uses it while the window is attached).
	@ObservationIgnored private let pointer: PagePointer
	@ObservationIgnored private let tracker = ChromeTracker()
	@ObservationIgnored private(set) var forwarder: FullScreenClickForwarder?
	@ObservationIgnored private(set) var drag: TitlebarDrag?
	@ObservationIgnored private(set) var keyboard: PageKeyboard?
	@ObservationIgnored private(set) var sideButtons: SideButtons?
	@ObservationIgnored private weak var window: NSWindow?
	/// The window's close, followed while it is attached.
	@ObservationIgnored private var closing: Observers<PiWindowModel>?
	/// What starts the Pi this window shows, if anything.
	@ObservationIgnored private(set) var localPi: LocalPi?
	@ObservationIgnored private var localFollower: UUID?
	/// Asks the app's directory of Pis anew: when the Pi stops answering, the cover says what the directory then knows
	/// of it.
	@ObservationIgnored private let refreshPis: RefreshPisAction

	isolated deinit {
		if let localFollower { localPi?.unfollow(localFollower) }
	}

	/// The model of a window showing the Pi `route` reaches, which `localPi` starts (none: nothing starts it), its page
	/// loading `shown` once signed in (the route the window last showed of that Pi; none: the Pi's root), asking
	/// `refreshPis` when the Pi stops answering; a link to another site goes to `open` (the person's browser), a
	/// download to `downloads` (none: the page downloads nothing).
	init(
		route: Pi.Route, shown: String? = nil, localPi: LocalPi? = nil,
		refreshPis: RefreshPisAction = RefreshPisAction(directory: nil), downloads: Downloads? = nil,
		open: @escaping @MainActor (URL) -> Void = { NSWorkspace.shared.open($0) }
	) {
		self.refreshPis = refreshPis
		// Made once, for the connection and the store alike.
		let (connection, storeID) = route.connection()
		host = PageHost(storeID: storeID, downloads: downloads, open: open)
		pageModel = PageModel(
			WindowMachine(route: shown), connection: connection, storeID: storeID, outbox: host.bridge.outbox)
		pointer = PagePointer { [outbox = host.bridge.outbox] at, ask in outbox.sendPointer(at: at, ask: ask) }
		fileDrag = FileDrag(
			outbox: host.bridge.outbox, origin: { [outbox = host.bridge.outbox] in outbox.origin },
			isPage: { [store = host.store] in $0.configuration.websiteDataStore === store })
		tracker.onChange = { [weak self] areas in self?.measured(areas) }
		host.webView = { [weak self, store = host.store] in
			self?.window?.contentView?.webView { $0.configuration.websiteDataStore === store }
		}
		pageModel.attach(self)
		host.tell(pageModel)
		self.localPi = localPi
		localFollower = localPi?.follow { [weak self] state in self?.localPiChanged(state) }
	}

	/// The page in WebKit.
	var page: WebPage { host.page }

	/// The page's dialogs.
	var dialogs: PageDialogs { host.dialogs }

	/// What the window shows.
	var state: WindowState { pageModel.state }

	/// A start that ended ends the window's wait for the Pi at once, in the same turn: its cover never shows the
	/// start's end over a Pi that is there by now, and the page comes up to a second sooner.
	///
	/// The wait it ends counts no more: each wait is numbered, and only the latest one's second counts (else the second
	/// of this one would end the next wait too, and two would ask in turn from then on).
	private func localPiChanged(_ local: LocalPiState) {
		guard case .started = local else { return }
		pageModel.askAgain()
	}

	// MARK: - The window

	/// The window is there: measure it, drag it, pass the full-screen bar's clicks on, until it closes.
	func attach(to window: NSWindow) {
		// The view that hands the window over may be moved into it again (SwiftUI re-hosting it): attached once.
		guard self.window !== window else { return }
		// By the attachment, not the window, which is held weakly: one released without closing left its parts in.
		if closing != nil { detach() }
		self.window = window
		// No window tabs: any tabs are the page's (ERNDL-1107), and a tab bar would grow the bar the titlebar area is
		// measured from. The app turns automatic tabbing off before its first window (PiApp.swift: windows tabbed
		// before their model is attached stay so); this window never joins one either.
		window.tabbingMode = .disallowed
		window.appearance = Self.look(of: appearance)
		// The window keeps the system's background: one of its own (the page's colour) makes AppKit paint the bar's row
		// opaque over a full-screen window, also in the transparent mode (measured, 2026-11-28). The cover hides the
		// window until the page is ready.
		forwarder = FullScreenClickForwarder(window: window)
		drag = TitlebarDrag(window: window, pointer: pointer)
		// The page's web view by its data store, the Pi's own.
		keyboard = PageKeyboard(window: window) { [store = host.store] in $0.configuration.websiteDataStore === store }
		fileDrag.window = window
		sideButtons = SideButtons(window: window) { [weak self] in self?.go($0) }
		// Its first measurement comes as a change (`measured`).
		tracker.attach(window)
		followCover()
		let closing = Observers(self)
		closing.observe(.willClose, of: window) { $0.detach() }
		// Who can see the window, for a Pi whose asks cost (PiWait): its waits pause while no one can, and start again
		// at once as the person turns to it.
		closing.observe(.didBecomeKey, of: window) { $0.pageModel.attended() }
		closing.observe(.didBecomeActive) { model in
			model.followWatched()
			model.pageModel.attended()
		}
		closing.observe(.didResignActive) { $0.followWatched() }
		closing.observe(.didMiniaturize, of: window) { $0.followWatched() }
		closing.observe(.didDeminiaturize, of: window) { $0.followWatched() }
		self.closing = closing
		followWatched()
	}

	/// Tells the page's model whether someone can see the window: the app active, the window not minimized.
	private func followWatched() {
		pageModel.follow(watched: NSApp.isActive && window?.isMiniaturized == false)
	}

	/// Stops following the window: it closed, or it shows another Pi now (PiWindow.swift).
	func detach() {
		fileDrag.window = nil
		fileDrag.reset()
		forwarder?.stop()
		drag?.stop()
		keyboard?.stop()
		sideButtons?.stop()
		// Dropped, not only stopped: an answer or a state change coming before the run ends reaches none of them, nor
		// does a page's dialog come to the closed window (a fetch's `alert` after the close began a sheet on it).
		forwarder = nil
		drag = nil
		keyboard = nil
		sideButtons = nil
		host.dialogs.window = nil
		tracker.detach()
		closing?.removeAll()
		closing = nil
		window = nil
	}

	private func measured(_ areas: SafeAreas) {
		forwarder?.area = areas.titlebarArea
		// The values before the drag's area (the model's transition follows the cover): the page's answers come from
		// its new layout.
		pageModel.measured(areas)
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
	/// comes any more (the document of a Pi that went away opened one over the cover).
	private func followCover() {
		drag?.area = state.isShown ? tracker.current?.titlebarArea ?? .zero : .zero
		keyboard?.follow(shown: state.isShown)
		switch state {
		case .shown: host.dialogs.window = window
		case .loading(let loading): host.dialogs.window = loading.document ? window : nil
		default: host.dialogs.window = nil
		}
	}

	// MARK: - Back, Forward and Home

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
	/// inside it changes its address (PageHost.swift), also one its bridge does not tell (Show anyway, a route too long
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
			case .back: host.page.backForwardList[-1]
			case .forward: host.page.backForwardList[1]
			}
		return item.flatMap { PageRoute.isPage($0.url, of: shown.origin) ? $0 : nil }
	}

	/// Whether the person's Home goes anywhere: while the page is shown.
	var canGoHome: Bool { state.isShown }

	/// The person's Home: the page shows the Pi's root, as a window switched to the Pi with no route of it does (the
	/// Pi's home app draws it), in a new history entry, without a reload; Back returns.
	func goHome() {
		pageModel.goHome()
	}

	/// The person's Back or Forward (`direction`): the page goes to the item that way, if there is one.
	func go(_ direction: PageHistory.Direction) {
		guard let item = item(direction) else { return }
		_ = host.page.load(item)
	}
}

extension PiWindowModel: PageView {
	var address: URL? { host.page.backForwardList.currentItem?.url }

	var hasAddress: Bool { host.page.url != nil }

	var isLoading: Bool { host.page.isLoading }

	var isMeasured: Bool { tracker.current != nil }

	func load(_ request: URLRequest) {
		_ = host.page.load(request)
	}

	func reload() {
		_ = host.page.reload()
	}

	func evaluate(_ script: String, arguments: sending [String: Any]) async throws -> Any? {
		try await host.page.evaluate(script, arguments: arguments)
	}

	/// Has the page trust what `state` names (PageHost.swift); follows the cover, and, with a new state, where Back and
	/// Forward go.
	func show(_ state: WindowState, changed: Bool) {
		host.trust(state)
		followCover()
		// Not at each measurement while the window resizes: the history moves with the state, the address or a route.
		if changed { followHistory() }
	}

	func giveAgain() {
		drag?.giveAgain()
	}

	func take(_ answer: PointerAnswer) {
		drag?.take(answer)
	}

	/// Follows the page's light or dark preference with the window and its cover: `system` follows macOS, a scheme the
	/// page forces is forced.
	///
	/// The preference, not the scheme it resolves to: a page that follows the system follows the window's look, which
	/// then never loops back into it (ERNDL-1474, section 4, the host's rule 6).
	func follow(_ preference: Appearance) {
		appearance = preference
		window?.appearance = Self.look(of: preference)
	}

	func follow(_ change: FileDragChange) {
		switch change {
		case .reset: fileDrag.reset()
		case .offered(let files): fileDrag.offered(files)
		case .answered(let ask, let url): fileDrag.answered(ask: ask, url: url)
		}
	}

	func historyMoved() {
		followHistory()
	}

	func piStoppedAnswering() {
		refreshPis()
	}
}
