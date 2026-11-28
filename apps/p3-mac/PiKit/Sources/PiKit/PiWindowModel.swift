// The window's model: the Pi it shows and the page showing it.
//
// It signs in: it asks the Pi's command channel for an owner link (again every second while no Pi answers: the app
// never starts one), redeems it itself (OwnerSignIn.swift; a link used up meanwhile is replaced by a fresh one) into
// the Pi's own data store (PiDataStore.swift), and loads the Pi's root once the window's safe areas are measured, so
// the page's first layout already has them. It shows a document only once its bridge said `hello` in the app's version
// and the page reported its first render: until then, and again for each new document (a reload, a page restored from
// the back-forward cache), the window shows the loading view in the page's background colour, so nothing flashes. When
// the page's process ends or the Pi goes away it signs in again: a Pi started again may have another port and another
// sign-in key. The safe areas go to the page, the window's drag and the full-screen bar's forwarder on every change;
// the page's controls go to the window's drag.
import AppKit
import Observation
import WebKit

@MainActor
@Observable
final class PiWindowModel {
	/// Whether the page is on screen: it said hello and reported its first render since its document committed.
	private(set) var pageShown = false
	/// Whether the app found no Pi to show (it keeps asking).
	private(set) var waitingForPi = false

	let page: WebPage
	@ObservationIgnored private let cookies: WKHTTPCookieStore
	@ObservationIgnored private let channel: CommandChannel
	@ObservationIgnored private let bridge: HostBridge
	@ObservationIgnored private let navigation = PageNavigation()
	@ObservationIgnored private let dialogs = PageDialogs()
	@ObservationIgnored private let tracker = ChromeTracker()
	@ObservationIgnored private var forwarder: FullScreenClickForwarder?
	/// The window's drag, which takes the current document's controls.
	@ObservationIgnored private(set) var drag: TitlebarDrag?
	@ObservationIgnored private weak var window: NSWindow?
	@ObservationIgnored private var closing: NSObjectProtocol?
	/// The Pi's page to load once the safe areas are measured, signed in; none once loaded.
	@ObservationIgnored private var pending: URL?
	/// Whether a document committed since the app signed in: until then the page's messages are the previous sign-in's
	/// document's, which is trusted no more (also when the Pi came back on the same origin).
	@ObservationIgnored private var committed = false
	/// Whether the current document's bridge said `hello` in the app's version: only then may it show itself, and only
	/// its controls count.
	@ObservationIgnored private var greeted = false
	/// Whether a navigation started whose document has not committed yet: a `rendered` until then is the outgoing
	/// document's.
	@ObservationIgnored private var loading = false
	/// Whether the outgoing document said it rendered while `loading`: shown if the navigation ends without a commit.
	@ObservationIgnored private var renderedMeanwhile = false

	/// The data directory of the Pi the app shows: the user default `PiDataDirectory` (as `p3 --dir`), else the
	/// default Pi's, `~/.pi/p3/default`.
	static var dataDirectory: URL {
		if let path = UserDefaults.standard.string(forKey: "PiDataDirectory") {
			return URL(filePath: (path as NSString).expandingTildeInPath, directoryHint: .isDirectory)
		}
		return URL.homeDirectory.appending(path: ".pi/p3/default", directoryHint: .isDirectory)
	}

	/// The model of a window showing the Pi in `dataDirectory` (the one the app shows by default).
	init(dataDirectory: URL = PiWindowModel.dataDirectory) {
		// Resolved once, for the channel and the store alike: a link moved meanwhile cannot sign another Pi in here.
		let directory = piDataDirectory(dataDirectory)
		channel = CommandChannel(dataDirectory: directory)
		var configuration = WebPage.Configuration()
		configuration.websiteDataStore = WKWebsiteDataStore(forIdentifier: piDataStoreID(for: directory))
		cookies = configuration.websiteDataStore.httpCookieStore
		bridge = HostBridge(configuration: &configuration)
		page = WebPage(configuration: configuration, navigationDecider: navigation, dialogPresenter: dialogs)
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
		dialogs.window = window
		// The window keeps the system's background: one of its own (the page's colour) makes AppKit paint the bar's row
		// opaque over a full-screen window, also in the transparent mode (measured, 2026-11-28). The loading view covers
		// the window until the page rendered.
		forwarder = FullScreenClickForwarder(window: window)
		drag = TitlebarDrag(window: window)
		tracker.attach(window)
		// The tracker reports changes only; a window of the same size as the one before is none.
		drag?.area = tracker.current?.titlebarArea ?? .zero
		forwarder?.area = tracker.current?.titlebarArea ?? .zero
		closing = NotificationCenter.default.addObserver(forName: NSWindow.willCloseNotification, object: window, queue: .main) {
			[weak self] _ in MainActor.assumeIsolated { self?.detach() }
		}
	}

	private func detach() {
		forwarder?.stop()
		drag?.stop()
		tracker.detach()
		if let closing { NotificationCenter.default.removeObserver(closing) }
		closing = nil
		window = nil
	}

	/// Signs in to the Pi and follows the page's navigations, as long as the window is open.
	func run() async {
		// A root this run signed in to but did not load is loaded by no other run.
		defer { pending = nil }
		async let navigations: Void = followNavigations()
		await signIn()
		await navigations
	}

	/// Asks the command channel until a Pi answers and the web view is signed in with its owner link, then loads the
	/// Pi's root once the safe areas are measured. The document shown until then is trusted no more.
	private func signIn() async {
		pageShown = false
		renderedMeanwhile = false
		committed = false
		greeted = false
		drag?.controls = []
		bridge.origin = nil
		navigation.origin = nil
		var refused = false
		while !Task.isCancelled {
			do {
				let found = try await channel.connect()
				try await redeemOwnerLink(of: found, into: cookies)
				// A window closed while the Pi answered loads nothing.
				guard !Task.isCancelled else { return }
				bridge.origin = found.origin
				navigation.origin = found.origin
				waitingForPi = false
				pending = found.origin
				loadIfReady()
				return
			} catch OwnerSignInError.refused where !refused {
				// The link was used up before the app redeemed it (someone asked for another): a fresh one after a short
				// pause. A p3 that refuses again is asked every second, as one that does not answer.
				refused = true
				try? await Task.sleep(for: .milliseconds(100))
			} catch {
				waitingForPi = true
				try? await Task.sleep(for: .seconds(1))
			}
		}
	}

	private func measured(_ areas: SafeAreas) {
		drag?.area = areas.titlebarArea
		forwarder?.area = areas.titlebarArea
		bridge.update(areas)
		loadIfReady()
	}

	/// Loads the Pi's page once both the sign-in and the window's first safe areas are there.
	private func loadIfReady() {
		guard let root = pending, tracker.current != nil else { return }
		pending = nil
		loading = true
		_ = page.load(root)
	}

	/// Hides the page while a new document loads, until it rendered; signs in again when its process ended or the Pi
	/// went away.
	private func followNavigations() async {
		while !Task.isCancelled {
			do {
				for try await event in page.navigations {
					switch event {
					case .startedProvisionalNavigation:
						loading = true
					case .committed:
						loading = false
						renderedMeanwhile = false
						committed = bridge.origin != nil
						greeted = false
						pageShown = false
						drag?.controls = []
						bridge.resend()
					case .receivedServerRedirect, .finished:
						break
					@unknown default:
						break
					}
				}
				return
			} catch WebPage.NavigationError.webContentProcessTerminated {
				loading = false
				await signIn()
			} catch WebPage.NavigationError.failedProvisionalNavigation(let error) where Self.unreachable(error) {
				loading = false
				await signIn()
			} catch WebPage.NavigationError.pageClosed {
				return
			} catch {
				// A load the page or the app cancelled: the document shown stays, shown if it rendered meanwhile, unless
				// another navigation replaced the cancelled one (WebKit is still loading then).
				loading = page.isLoading
				if !loading {
					if renderedMeanwhile { pageShown = true }
					renderedMeanwhile = false
				}
			}
		}
	}

	/// Whether a failed load means the Pi is gone (not a load the page or the app cancelled).
	private static func unreachable(_ error: any Error) -> Bool {
		let error = error as NSError
		return error.domain == NSURLErrorDomain && error.code != NSURLErrorCancelled
	}

	private func received(_ message: PageMessage) {
		guard committed else { return }
		switch message {
		case .hello(let version):
			greeted = version == HostBridge.version
			// A bridge of another version (an apply of the plugin brought it): its page is covered, its controls unknown.
			if !greeted {
				pageShown = false
				renderedMeanwhile = false
				drag?.controls = []
			}
		case .rendered:
			guard greeted else { return }
			if loading { renderedMeanwhile = true } else { pageShown = true }
		case .controls(let rects):
			if greeted { drag?.controls = rects }
		}
	}
}
