import Foundation
import OSLog
import Observation
import PiCore
import UIKit
import WebKit

/// What the app does for a page's messages.
public struct PageActions {
	/// The page put the share with this id into a composer.
	public var composed: @MainActor (String) -> Void = { _ in }
	/// The page is on screen in a new visit.
	///
	/// A visit starts after each sign-in, reload, or restart of the page's process. This is also called for a page
	/// shown without one (`RoamPage.visit`).
	public var ready: @MainActor () -> Void = {}
	/// The page cannot come on screen by itself for now (`RoamPage.isStuck`).
	///
	/// This is called again after each failed try.
	public var stuck: @MainActor () -> Void = {}
	/// The page's share sheet closed, and whether the person shared something.
	public var shared: @MainActor (Bool) -> Void = { _ in }
	/// The page's route changed.
	public var moved: @MainActor (String) -> Void = { _ in }

	/// Actions that do nothing.
	public init() {}
}

/// A window's page of one Pi.
@MainActor
@Observable
public final class RoamPage {
	let model: PageModel
	@ObservationIgnored let web: RoamWebView
	@ObservationIgnored private let side: PageSide
	@ObservationIgnored private let bridge: HostBridge
	@ObservationIgnored private let navigation: PageNavigation
	@ObservationIgnored let dialogs = PageDialogs()
	@ObservationIgnored private lazy var row = KeyRowView(
		onKey: { [weak self] in self?.send(NativeHostMessage.key(id: $0).json) },
		onDismiss: { [weak self] in self?.web.endEditing(true) })
	/// What the app does for the page's messages.
	@ObservationIgnored public var actions = PageActions()

	/// The downloads of the page's sign-in.
	public let downloads: Downloads
	fileprivate(set) var appearance = Appearance.system
	private(set) var trouble: PiTrouble?
	/// Whether the page's share sheet is open.
	///
	/// The page must stay until the sheet is gone, because the sheet is presented over it.
	public private(set) var isSharing = false
	var preview: URL?
	/// Whether Back goes anywhere.
	public private(set) var canGoBack = false
	/// Whether Forward goes anywhere.
	public private(set) var canGoForward = false

	@ObservationIgnored private var layout: PageLayout?
	@ObservationIgnored private var controls: [PageLayout.Control: CGRect] = [:]
	@ObservationIgnored fileprivate var areas: SafeAreas?
	@ObservationIgnored private var observations: [NSKeyValueObservation] = []
	@ObservationIgnored private var waitingRoute: String?
	/// Whether iOS ended the web content process while the app was in the background.
	///
	/// The model hears of it when the person returns. A reload in the background would end the same way and count as
	/// the second failure.
	@ObservationIgnored private var endedUnseen = false
	@ObservationIgnored private var isSeen = true
	@ObservationIgnored private var lastMoved: String?
	@ObservationIgnored private var latestVisit = UUID()
	@ObservationIgnored private var toldReady: UUID?

	/// A page of the Pi that `access` reaches.
	///
	/// It opens at `route`, or at the Pi's home for `nil`. Links to other sites go to `open`, and files go to
	/// `downloads`.
	public init(
		_ access: any PiAccess, route: String? = nil, downloads: Downloads,
		open: @escaping @MainActor (URL) -> Void = { UIApplication.shared.open($0) }
	) {
		let configuration = WKWebViewConfiguration()
		configuration.websiteDataStore = WKWebsiteDataStore(forIdentifier: access.dataStoreID)
		configuration.allowsInlineMediaPlayback = true
		configuration.ignoresViewportScaleLimits = false
		bridge = HostBridge(configuration: configuration)
		web = RoamWebView(configuration: configuration)
		#if DEBUG
			web.isInspectable = true
		#endif
		navigation = PageNavigation(downloads: downloads, open: open)
		let connection = AccessConnection(access)
		model = PageModel(connection, route: route, outbox: bridge.outbox)
		self.downloads = downloads
		bridge.outbox.page = web
		side = PageSide(web: web)
		model.attach(side)
		side.page = self
		web.navigationDelegate = navigation
		web.uiDelegate = dialogs
		navigation.model = model
		navigation.onCommit = { [weak self] in
			self?.dialogs.cancelOpen()
			self?.latestVisit = UUID()
		}
		navigation.onFile = { [weak self] file in self?.preview = file }
		navigation.onProcessEnd = { [weak self] in self?.processEnded() }
		connection.onTrouble = { [weak self] in
			self?.trouble = $0
			self?.actions.stuck()
		}
		bridge.onMessage = { [weak self] message in self?.take(message) }
		bridge.onNative = { [weak self] message in self?.take(message) }
		followHistory()
	}

	var state: WindowState { model.state }

	/// Whether the page is on screen.
	public var isShown: Bool { model.state.isShown }

	/// Whether the page cannot come on screen by itself for now.
	///
	/// The Pi does not answer or refuses the sign-in, or the page does not say `ready`.
	public var isStuck: Bool {
		if case .signedOut = state { return true }
		return !state.isShown && (trouble != nil || state.trouble != nil)
	}

	/// The page's visit, while the page is on screen and speaks the bridge with the app.
	///
	/// The phone's messages count only in a visit. None is left after the page's `bye` or a `hello` in another version.
	public var visit: UUID? { state.isShown && state.isAnswered ? latestVisit : nil }

	/// The route that the window shows of its Pi, or will show.
	public var route: String? { waitingRoute ?? model.shownRoute }

	func run() async { await model.run() }

	// MARK: - The person

	/// Goes back in the page's history.
	public func goBack() { go(-1) }

	/// Goes forward in the page's history.
	public func goForward() { go(1) }

	/// Shows the Pi's home in a new history entry.
	public func goHome() { if isShown { show(route: "/") } }

	/// Loads what the window shows again, as a browser's Reload does.
	public func reload() { model.reload() }

	/// Whether `reload()` does anything now.
	public var canReload: Bool { model.state.reload != nil }

	/// Shows `route` of this Pi in a new history entry, without a reload.
	///
	/// If the page is not on screen yet, the route waits for it.
	public func show(route: String) {
		guard state.isShown else {
			waitingRoute = route
			return
		}
		waitingRoute = nil
		// The bridge takes no fragment in a route.
		let key = String(route.prefix { $0 != "#" })
		if visit != nil, isRouteKey(key) {
			bridge.outbox.sendNavigate(to: key)
		} else if let origin = state.origin {
			// A page without a visit gets no messages, and every page refuses a route that breaks the bridge's rules.
			web.load(URLRequest(url: PageRoute.address(of: route, on: origin)))
		}
	}

	/// Asks the page to put `message` into a new session's composer, and returns whether it was sent.
	///
	/// Nothing is sent after `visit` ended. The page answers with the message's id (`PageActions.composed`).
	public func compose(_ message: ComposeMessage, in visit: UUID) -> Bool {
		guard visit == self.visit else { return false }
		send(message.json)
		return true
	}

	/// Asks the page to drop the share `id`, unless a composer has it already.
	///
	/// Nothing is sent without a visit.
	public func discard(_ id: String) { send(NativeHostMessage.discard(id: id).json) }

	/// Asks for the Pi again at once, if the window waits for it or gave up.
	public func retry() {
		if case .fallback = state { model.signIn() } else { model.attended() }
	}

	func tryAgain() {
		trouble = nil
		retry()
		if model.state.trouble != nil { model.signIn() }
	}

	func follow(seen: Bool) {
		isSeen = seen
		model.follow(watched: seen)
		guard seen else { return }
		if endedUnseen {
			endedUnseen = false
			model.failed(.processEnded)
		} else if case .fallback(let fallback) = state, fallback.reason != .signInRefused {
			model.signIn()
		}
		model.attended()
	}

	private func processEnded() {
		if isSeen { model.failed(.processEnded) } else { endedUnseen = true }
	}

	// MARK: - The history

	private func followHistory() {
		let changed: @MainActor () -> Void = { [weak self] in
			// WebKit updates its back-forward list a moment after these properties change.
			Task { @MainActor in self?.model.addressChanged() }
		}
		observations = [
			web.observe(\.url) { _, _ in MainActor.assumeIsolated { changed() } },
			web.observe(\.canGoBack) { _, _ in MainActor.assumeIsolated { changed() } },
			web.observe(\.canGoForward) { _, _ in MainActor.assumeIsolated { changed() } },
		]
	}

	private func item(_ steps: Int) -> WKBackForwardListItem? {
		guard case .shown(let shown) = state, let item = web.backForwardList.item(at: steps),
			PageRoute.isPage(item.url, of: shown.origin)
		else { return nil }
		return item
	}

	private func go(_ steps: Int) {
		if let item = item(steps) { web.go(to: item) }
	}

	// MARK: - The page's messages

	private func take(_ message: PageMessage) {
		switch message {
		case .hello, .foreignHello, .bye:
			web.row = nil
			latestVisit = UUID()
		default: break
		}
		model.take(message)
	}

	private func take(_ message: NativePageMessage) {
		guard state.isAnswered else { return }
		switch message {
		case .haptic(let style): if state.isShown { Haptics.play(style) }
		case .share(let share): if state.isShown { self.share(share) }
		case .keys(let keys):
			if let keys { row.items = keys }
			web.row = keys == nil ? nil : row
		case .composed(let id): actions.composed(id)
		}
	}

	/// Sends `message` to the page on screen, without waiting for the message before.
	///
	/// WebKit delivers these calls and the keyboard's letters in the order they were made. A message that waits here
	/// would arrive after a letter typed later.
	private func send(_ message: String) {
		guard visit != nil, let origin = bridge.outbox.origin else { return }
		web.callAsyncJavaScript(
			HostBridge.script, arguments: ["origin": origin.serialized, "json": message], in: nil, in: .page
		) { result in
			guard case .failure(let error) = result else { return }
			Logger.window.error(
				"bridge: a message did not reach the page: \(error.code, privacy: .public) \(error, privacy: .private)")
		}
	}

	private func share(_ share: PageShare) {
		guard let presenter = dialogs.presenter else { return }
		let items: [Any] = (share.text.map { [$0] } ?? []) + (share.url.map { [$0] } ?? [])
		let sheet = UIActivityViewController(activityItems: items, applicationActivities: nil)
		sheet.title = share.title
		sheet.completionWithItemsHandler = { [weak self] _, completed, _, _ in
			self?.isSharing = false
			self?.actions.shared(completed)
		}
		sheet.popoverPresentationController?.sourceView = web
		sheet.popoverPresentationController?.sourceRect = CGRect(x: web.bounds.midX, y: 60, width: 1, height: 1)
		var top = presenter
		while let next = top.presentedViewController, !next.isBeingDismissed { top = next }
		isSharing = true
		top.present(sheet, animated: true)
	}

	// MARK: - The safe areas

	func laidOut(_ layout: PageLayout) {
		guard layout != self.layout else { return }
		self.layout = layout
		measure()
	}

	func place(_ control: PageLayout.Control, at frame: CGRect?) {
		guard controls[control] != frame else { return }
		controls[control] = frame
		measure()
	}

	private func measure() {
		guard let areas = layout?.areas(controls: controls), areas != self.areas else { return }
		self.areas = areas
		model.measured(areas)
	}
}

// MARK: - What the table asks

extension RoamPage {
	fileprivate func show(_ state: WindowState, changed: Bool) {
		let trusted = state.trustedOrigin
		if dialogs.origin != trusted { dialogs.origin = trusted }
		navigation.allowed = state.navigations
		guard changed else { return }
		if !state.isShown { web.endEditing(true) }
		if !state.isAnswered { web.row = nil }
		web.isUserInteractionEnabled = state.isShown
		historyMoved()
		guard state.isShown else {
			if isStuck { onNextTurn { $0.actions.stuck() } }
			return
		}
		trouble = nil
		onNextTurn { $0.shown() }
	}

	/// Runs `work` once the model is done with its change: `show` is called in the middle of one, and `work` may start
	/// another.
	private func onNextTurn(_ work: @escaping @MainActor (RoamPage) -> Void) {
		Task { @MainActor [weak self] in if let self { work(self) } }
	}

	private func shown() {
		guard state.isShown else { return }
		if let waitingRoute { show(route: waitingRoute) }
		guard visit == nil || visit != toldReady else { return }
		toldReady = visit
		actions.ready()
	}

	fileprivate func historyMoved() {
		let (back, forward) = (item(-1) != nil, item(1) != nil)
		if back != canGoBack { canGoBack = back }
		if forward != canGoForward { canGoForward = forward }
		guard state.isShown, let route = model.shownRoute, route != lastMoved else { return }
		lastMoved = route
		actions.moved(route)
	}
}

@MainActor
private final class PageSide: @MainActor PageView {
	weak var page: RoamPage?
	private let web: RoamWebView

	init(web: RoamWebView) { self.web = web }

	var address: URL? { web.backForwardList.currentItem?.url }
	var hasAddress: Bool { web.url != nil }
	var isLoading: Bool { web.isLoading }
	var isMeasured: Bool { page?.areas != nil }

	func load(_ request: URLRequest) { web.load(request) }
	func reload() { web.reload() }

	@MainActor func evaluate(_ script: String, arguments: sending [String: Any]) async throws -> Any? {
		try await web.evaluate(script, arguments: arguments)
	}

	func show(_ state: WindowState, changed: Bool) { page?.show(state, changed: changed) }
	func follow(_ preference: Appearance) { page?.appearance = preference }
	func historyMoved() { page?.historyMoved() }
}
