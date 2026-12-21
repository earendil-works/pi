// The window's page in WebKit: the web page of one Pi, on the Pi's own data store (PiDataStore.swift), with the host
// bridge (HostBridge.swift), the navigation decider (PageNavigation.swift), the page's dialogs (PageDialogs.swift) and
// the taker of its downloads (Downloads.swift), which it puts in front of the web view's navigation delegate as the
// decider decides a download, the web view found in the window by the window's model (`webView`). It asks the window's
// model whether a load of the main frame loses the Pi (the decider's `losesThePi`), and tells it (PageModel.swift) what
// WebKit says of the page: its navigations and their failures, each as the model takes it, followed for the page's
// life, not a run's (the page and its navigations outlive a run, and a run started again misses none), and the page's
// address as it changes (also within a document: WebPage's navigation events come after the address moved, so the
// model reads the address as it changes, not there).

import Foundation
import Observation
import WebKit

/// The window's page of one Pi in WebKit.
@MainActor
final class PageHost {
	let page: WebPage
	/// The Pi's own data store.
	let store: WKWebsiteDataStore
	let bridge: HostBridge
	private let navigation: PageNavigation
	let dialogs = PageDialogs()
	/// The app's downloads, which the page's go to; none: the page downloads nothing.
	private let downloads: Downloads?
	/// The page's web view, as the window's model finds it in the window; none while it is in none.
	var webView: @MainActor () -> WKWebView? = { nil }
	/// The taker of the page's downloads, once one was asked for: the web view holds its delegate weakly.
	private var taker: Downloads.Taker?
	/// The model told what happens to the page, held strongly: it holds nothing of the host, and lives as long as the
	/// page.
	private var model: PageModel?
	/// The page's navigations followed for its life (`follow`).
	private var follower: Task<Void, Never>?

	isolated deinit {
		follower?.cancel()
	}

	/// The page of the Pi whose data store is `storeID`, a link to another site going to `open`, its downloads to
	/// `downloads`.
	init(storeID: UUID, downloads: Downloads?, open: @escaping @MainActor (URL) -> Void) {
		var configuration = WebPage.Configuration()
		store = WKWebsiteDataStore(forIdentifier: storeID)
		configuration.websiteDataStore = store
		self.downloads = downloads
		bridge = HostBridge(configuration: &configuration)
		navigation = PageNavigation(open: open)
		page = WebPage(configuration: configuration, navigationDecider: navigation, dialogPresenter: dialogs)
		// In every configuration and both variants (`com.earendil.pi-roam.dev`, `com.earendil.pi-roam`); tying it to
		// the packaged app's build configuration is ERNDL-1087's.
		page.isInspectable = true
		bridge.outbox.page = page
		navigation.takesDownloads = { [weak self] in self?.takesDownloads() ?? false }
	}

	/// Whether the page's next download comes to the app's downloads: the taker in front of the web view's delegate,
	/// put there now if it is not (also in front of a delegate `WebPage` set anew).
	private func takesDownloads() -> Bool {
		guard let downloads, let view = webView() else { return false }
		taker = Downloads.Taker.put(in: view, for: downloads, unless: taker)
		return taker != nil
	}

	/// Tells `model` what happens to the page from now on, for the page's life: its bridge's messages, its navigations
	/// and its address.
	func tell(_ model: PageModel) {
		self.model = model
		bridge.onMessage = { message in model.take(message) }
		navigation.losesThePi = { url in model.losesThePi(at: url) }
		follower = Self.follow(page, for: self)
		followAddress()
	}

	/// Follows the navigations of `page` for the life of `host`.
	///
	/// Holds the host only while it tells the model an event.
	private static func follow(_ page: WebPage, for host: PageHost) -> Task<Void, Never> {
		Task { [weak host] in
			while !Task.isCancelled {
				do {
					for try await event in page.navigations {
						guard let host else { return }
						host.navigated(event)
					}
					return
				} catch WebPage.NavigationError.pageClosed {
					return
				} catch {
					guard let host else { return }
					host.failed(error)
				}
			}
		}
	}

	/// Tells the model a navigation event of the page.
	private func navigated(_ event: WebPage.NavigationEvent) {
		switch event {
		case .startedProvisionalNavigation:
			model?.navigationStarted()
		case .committed:
			// The document before is gone, with its dialogs.
			dialogs.cancelOpen()
			model?.committed()
		case .finished:
			model?.finished()
		case .receivedServerRedirect:
			break
		@unknown default:
			break
		}
	}

	/// Tells the model a navigation's failure.
	private func failed(_ error: any Error) {
		switch error {
		case WebPage.NavigationError.webContentProcessTerminated:
			model?.failed(.processEnded)
		case WebPage.NavigationError.failedProvisionalNavigation(let cause):
			model?.failed(.beforeCommit(cause))
		default:
			// A load that failed after its commit: WebPage throws the URL error itself then.
			model?.failed(.afterCommit(error))
		}
	}

	/// Tells the model each change of the page's address, for the page's life.
	///
	/// It follows what the model reads, the history's current entry (and the page's address, which moves with it).
	private func followAddress() {
		withObservationTracking {
			_ = page.backForwardList.currentItem?.url
			_ = page.url
		} onChange: { [weak self] in
			Task { @MainActor in
				guard let self else { return }
				self.model?.addressChanged()
				self.followAddress()
			}
		}
	}

	/// Has the page's dialogs and its navigation decider trust what `state` names, and nothing else.
	func trust(_ state: WindowState) {
		let trusted = state.trustedOrigin
		if dialogs.origin != trusted { dialogs.origin = trusted }
		navigation.allowed = state.navigations
	}
}

extension WebPage: BridgeOutbox.Page {
	/// Runs the bridge's script (`HostBridge.script`) for `message`, in a document on `origin` only.
	///
	/// - Throws: The script failed: its document went away under it, its process ended, or the page broke what it
	///   uses.
	func runScript(_ message: HostMessage, origin: Origin) async throws {
		_ = try await callJavaScript(
			HostBridge.script, arguments: ["origin": origin.serialized, "json": message.json], contentWorld: .page)
	}
}

extension WebPage: PageSignIn.Evaluator {
	/// Runs `script` in the page's main frame and world (`callJavaScript`).
	///
	/// - Throws: The script threw, or its document went away under it.
	func evaluate(_ script: String, arguments: sending [String: Any]) async throws -> Any? {
		try await callJavaScript(script, arguments: arguments)
	}
}
