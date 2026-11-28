// The window's model: the Pi it shows and the page showing it.
//
// It signs in: it asks the Pi's command channel for an owner link (again every second while no Pi answers: the app
// never starts one) and loads the link once the window's safe areas are measured, so the page's first layout already
// has them. It shows the page only once the page reported its first render: until then, and again for each new document
// (a reload, a page restored from the back-forward cache), the window shows the loading view in the page's background
// colour, so nothing flashes. When the page's process ends or the Pi goes away it signs in again with a fresh link: the
// owner link is used up at the first sign-in, and a page reloaded without it would stay on the loading view. The safe
// areas go to the page, the window's drag and the full-screen bar's forwarder on every change; the page's controls go
// to the window's drag.
import AppKit
import Observation
import WebKit

@MainActor
@Observable
final class PiWindowModel {
	/// Whether the page is on screen: it reported its first render since its document loaded.
	private(set) var pageShown = false
	/// Whether the app found no Pi to show (it keeps asking).
	private(set) var waitingForPi = false

	let page: WebPage
	@ObservationIgnored private let channel: CommandChannel
	@ObservationIgnored private let bridge: HostBridge
	@ObservationIgnored private let navigation = PageNavigation()
	@ObservationIgnored private let dialogs = PageDialogs()
	@ObservationIgnored private let tracker = ChromeTracker()
	@ObservationIgnored private var forwarder: FullScreenClickForwarder?
	@ObservationIgnored private var drag: TitlebarDrag?
	@ObservationIgnored private weak var window: NSWindow?
	@ObservationIgnored private var closing: NSObjectProtocol?
	/// The owner link to load once the safe areas are measured; none once loaded.
	@ObservationIgnored private var pending: URL?
	/// Whether a navigation started whose document has not committed yet: a `rendered` until then is the outgoing
	/// document's.
	@ObservationIgnored private var loading = false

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
		channel = CommandChannel(dataDirectory: dataDirectory)
		var configuration = WebPage.Configuration()
		bridge = HostBridge(configuration: &configuration)
		page = WebPage(configuration: configuration, navigationDecider: navigation, dialogPresenter: dialogs)
		page.isInspectable = true
		bridge.page = page
		bridge.onMessage = { [weak self] message in self?.received(message) }
		tracker.onChange = { [weak self] areas in self?.measured(areas) }
	}

	/// The window is there: measure it, drag it, pass the full-screen bar's clicks on, paint it in the page's colour;
	/// until it closes.
	func attach(to window: NSWindow) {
		// The view that hands the window over may be moved into it again (SwiftUI re-hosting it): attached once.
		guard self.window !== window else { return }
		if self.window != nil { detach() }
		self.window = window
		dialogs.window = window
		window.backgroundColor = .piPageBackground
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
		// A link this run got but did not load is used by no other run.
		defer { pending = nil }
		async let navigations: Void = followNavigations()
		await signIn()
		await navigations
	}

	/// Asks the command channel until a Pi answers, then loads its owner link once the safe areas are measured. The
	/// document shown until then is trusted no more.
	private func signIn() async {
		pageShown = false
		bridge.origin = nil
		navigation.origin = nil
		while !Task.isCancelled {
			do {
				let found = try await channel.connect()
				// A window closed while the channel answered loads nothing.
				guard !Task.isCancelled else { return }
				bridge.origin = found.origin
				navigation.origin = found.origin
				waitingForPi = false
				pending = found.ownerLink
				loadIfReady()
				return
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

	/// Loads the owner link once both the link and the window's first safe areas are there.
	private func loadIfReady() {
		guard let link = pending, tracker.current != nil else { return }
		pending = nil
		loading = true
		_ = page.load(link)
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
						pageShown = false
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
				// A load the page or the app cancelled: the document shown stays, and may say it rendered.
				loading = false
			}
		}
	}

	/// Whether a failed load means the Pi is gone (not a load the page or the app cancelled).
	private static func unreachable(_ error: any Error) -> Bool {
		let error = error as NSError
		return error.domain == NSURLErrorDomain && error.code != NSURLErrorCancelled
	}

	private func received(_ message: PageMessage) {
		switch message {
		case .rendered: if !loading { pageShown = true }
		case .controls(let rects): drag?.controls = rects
		}
	}
}
