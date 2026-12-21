// The app's delegate: it holds the move to Applications (AppMove.swift), the starts of this Mac's Pis (LocalPis.swift),
// the directory of Pis (PiDirectory.swift: This Mac's and the default Pi's Radius account's), the app's updater
// (Updater.swift), the pages' downloads (Downloads.swift), whether the app goes on in the background
// (Background.swift), the menu bar item's Radius account (RadiusAccountSignIn.swift) and the menu bar item
// (MenuBarItem.swift) for the app's life, and runs the launch's steps in their order once the app finished launching,
// where the move's alert can show: first the background's step, which at a launch by the login item (the app opening at
// login, said by the launch's Apple event, `keyAELaunchedAsLogInItem`) closes the window SwiftUI opened and leaves the
// Dock (Background.swift); then the move; then, unless the app moved and quits, the updater's start and the check of
// This Mac's agent's service (AgentService.swift), only where the app stays unasked (a writable volume: from a
// read-only one Sparkle cannot replace the app, yet a failed check counts as its last), the start of the Pis the person
// left switched on (the default Pi, at login every one: LocalPis.swift) and the directory's first refresh (nothing
// lists Pis before: from a disk image it would copy the runtime before the move). It gives the Dock its menu of Pis
// (PiMenuContent.swift): a pick brings forward a window showing that Pi, else opens one (HIG, Dock menus); with ⌥, a
// new one. AppKit asks for it as the menu opens, which the directory takes as a menu opening (AppKit may tell no menu's
// tracking for the Dock's).
//
// The launch window and the window of a reopen with none are SwiftUI's own (its scene's default value, the default Pi).
// The menu bar item, AppKit's, opens windows through SwiftUI's `openWindow`, which no view's environment reaches there:
// the app's scenes hand it over (`WindowOpener`) before the launch ends (measured: a scene's `onChange(of:initial:)`
// runs first). AppKit's moments that the background decides go to it: the launch, the last window closed, a reopen; the
// person's Quit comes to it from the menus. The default Pi's coming up (attached or started) has the Radius account
// read its status, so the menu bar item's menu has it before any menu opens.
//
// It holds the link opener (LinkOpener.swift), to which it hands the URLs the app is opened with
// (`application(_:open:)`): the window group takes none (App/PiApp.swift), so a link opens its Pi's window or nothing.
// A launch by a link is a launch like any other where SwiftUI opens no window (measured).

import AppKit
import SwiftUI

/// The app's delegate: the move to Applications, the starts of this Mac's Pis, the directory of Pis, the updater, the
/// downloads, the background, the Radius account and the link opener, for the app's life.
@MainActor
public final class PiAppDelegate: NSObject, NSApplicationDelegate {
	/// The starts of this Mac's Pis, each shared by the windows showing its Pi.
	public let localPis: LocalPis
	/// The Pis the app knows.
	public let directory: PiDirectory
	/// The app's open windows, by their values.
	public let windows: OpenWindows
	/// The pages' downloads, one list for every window.
	public let downloads = Downloads()
	/// The move to Applications, which the windows' covers say.
	public let appMove: AppMove
	/// The app's updater; none in a build with no feed (Debug, a local package).
	public let updater: Updater?
	/// Whether Pi keeps running in the background.
	public let background: Background
	/// The default Pi's Radius account, for the menu bar item.
	public let radiusAccount: RadiusAccountSignIn
	/// The menu bar item's way to open windows: SwiftUI's `openWindow`, which the app's scenes hand over.
	public let windowOpener: WindowOpener
	/// The source of the default Pi's Radius account, which the menu bar item's Radius section lists: the app's own.
	private var accountSource: (any PiSource)?
	/// The menu bar item, made as the app finished launching.
	private var menuBarItem: MenuBarItem?
	private var agentService: AgentService?
	/// Opens the Pis' pages the app's deep links name: each its Pi's window, or nothing.
	private let linkOpener: LinkOpener

	/// The delegate of the app: the starts of its Pis, its directory of This Mac's Pis and the default Pi's Radius
	/// account's, its move to Applications, its updater, its background, its Radius account and its link opener (the
	/// bundle identifier the scheme), of the main bundle; the starts and This Mac's pi-roam share one copy of the
	/// runtime.
	public override convenience init() {
		let copies = RuntimeCopies.forApp()
		let payload = RuntimeCopies.payload(in: .main)
		let agentService = AgentService.forApp(payload: payload, copies: copies, bundle: .main)
		let localPis = LocalPis.forApp(payload: payload, copies: copies) { agentService?.serverEnvironment ?? [:] }
		let thisMac = ThisMacSource(roam: .forApp(payload: payload, copies: copies, bundle: .main))
		let radius = RadiusSource(defaultPi: localPis.defaultPi.channel)
		let opener = WindowOpener()
		let directory = PiDirectory(sources: [thisMac, radius], localPis: localPis)
		let background = Background(actions: .app(directory: directory, localPis: localPis))
		let windows = OpenWindows()
		// The app's URL scheme is its bundle identifier (App/Info.plist).
		let linkOpener = LinkOpener(
			defaultPi: localPis.defaultPi, directory: directory, scheme: Bundle.main.bundleIdentifier ?? "",
			actions: .app(windowOpener: opener, windows: windows, background: background))
		self.init(
			localPis: localPis, directory: directory, appMove: AppMove(), updater: Updater(bundle: .main),
			background: background,
			radiusAccount: RadiusAccountSignIn(
				channel: localPis.defaultPi.channel, confirmSignOut: SignOutAlert.confirm),
			windowOpener: opener, windows: windows, linkOpener: linkOpener)
		accountSource = radius
		self.agentService = agentService
	}

	/// The delegate running the launch with `localPis`, `directory`, `appMove`, `updater`, `background`,
	/// `radiusAccount`, `windowOpener`, `windows` and `linkOpener`.
	init(
		localPis: LocalPis, directory: PiDirectory, appMove: AppMove, updater: Updater?, background: Background,
		radiusAccount: RadiusAccountSignIn, windowOpener: WindowOpener, windows: OpenWindows, linkOpener: LinkOpener
	) {
		self.localPis = localPis
		self.directory = directory
		self.appMove = appMove
		self.updater = updater
		self.background = background
		self.radiusAccount = radiusAccount
		self.windowOpener = windowOpener
		self.windows = windows
		self.linkOpener = linkOpener
		super.init()
		// Followed for the app's life.
		_ = localPis.follow { [radiusAccount] pi, state in
			guard pi == .defaultPi else { return }
			switch state {
			case .attached, .started: radiusAccount.defaultPiCameUp()
			case .idle, .checking, .copying, .warming, .starting, .failed, .unavailable, .stopping, .stopped: break
			}
		}
	}

	/// Runs the launch's steps for the app's own bundle: the default window unless the launch restored windows or is
	/// the login item's, then the move and the rest.
	public func applicationDidFinishLaunching(_ notification: Notification) {
		if let accountSource { menuBarItem = makeMenuBarItem(account: accountSource) }
		let login = Self.launchedAsLoginItem()
		background.launched(login: login, pisSwitchedOn: localPis.anySwitchedOn)
		let bundle = Bundle.main.bundleURL
		launch(bundle, readOnly: AppLocation.isReadOnly(bundle), login: login)
	}

	/// The menu bar item, its Radius section the one of `account`: a pick opens the Pi through SwiftUI's `openWindow`,
	/// the app brought back into the Dock and forward; Sign In to Radius… opens the person's browser.
	private func makeMenuBarItem(account: any PiSource) -> MenuBarItem {
		let models = MenuBarItem.Models(
			directory: directory, localPis: localPis, background: background, radius: radiusAccount, account: account,
			updater: updater)
		return MenuBarItem(
			models: models,
			open: { [windowOpener, windows, background] pi, placement in
				guard let openWindow = windowOpener.openWindow else { return }
				OpenPiAction(openWindow: openWindow, windows: windows, background: background)(pi, placement)
			},
			signIn: { BrowserSignIn.app($0) })
	}

	/// Whether the app was launched as its login item, at login: the launch's Apple event says so.
	///
	/// Read while `applicationDidFinishLaunching` runs. The same event `SMAppService.mainApp` gives (Electron and Wails
	/// read it so; not measured here, which needs a login), and one a launch can give
	/// (`NSWorkspace.OpenConfiguration.appleEvent`: measured).
	static func launchedAsLoginItem() -> Bool {
		let event = NSAppleEventManager.shared().currentAppleEvent
		return event?.eventID == kAEOpenApplication
			&& event?.paramDescriptor(forKeyword: keyAEPropData)?.enumCodeValue == keyAELaunchedAsLogInItem
	}

	/// The app was asked to open `urls`: the link opener's, as SwiftUI gives none of them to a window
	/// (`handlesExternalEvents(matching: [])`, App/PiApp.swift).
	public func application(_ application: NSApplication, open urls: [URL]) {
		linkOpener.receive(urls)
	}

	/// The last window closed: whether the app quits now, as the background says.
	public func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
		background.lastWindowClosed()
	}

	/// The app was opened again while it runs (the Dock, Finder, Spotlight): back in the Dock, and SwiftUI's own
	/// reopen, which opens the default window where none is open.
	public func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
		background.reopened()
		return true
	}

	/// The launch's steps for the app at `bundle`, on a read-only volume or not (`readOnly`), at login or not
	/// (`login`): the move first, then, unless the app moved and quits, the updater's start and the agent's service's
	/// check where the app stays unasked, the starts of the Pis left switched on and the directory's first refresh.
	func launch(_ bundle: URL, readOnly: Bool, login: Bool = false) {
		appMove.atLaunch(bundle, readOnly: readOnly) { [localPis, directory, updater, agentService] stay in
			let startPis = {
				localPis.launched(login: login)
				directory.launched()
			}
			switch stay {
			case .notNeeded:
				updater?.start()
				Task {
					// Before the Pis start: the servers get the app's identity only while its service is registered.
					await agentService?.register()
					startPis()
					await agentService?.repair()
				}
			case .declined, .failed:
				// Still on the read-only volume.
				startPis()
			}
		}
	}

	/// The Dock's menu: the Pis, a pick bringing forward a window showing it, else opening one; the directory
	/// refreshes.
	public func applicationDockMenu(_ sender: NSApplication) -> NSMenu? {
		directory.dockMenuOpened()
		return NSHostingMenu(rootView: DockMenu(directory: directory, windows: windows))
	}
}

/// The Dock's menu of Pis, opening them through SwiftUI's `openWindow`.
private struct DockMenu: View {
	let directory: PiDirectory
	let windows: OpenWindows
	@Environment(\.openWindow) private var openWindow

	var body: some View {
		PiMenuContent(
			directory: directory, pick: .open(OpenPiAction(openWindow: openWindow, windows: windows), .existingOrNew),
			menu: .dock)
	}
}

/// SwiftUI's `openWindow` for the menu bar item, which no view's environment reaches: handed over as the app's scenes
/// are made, before the launch ends.
@MainActor
public final class WindowOpener {
	/// SwiftUI's action, once the scenes handed it over.
	public var openWindow: OpenWindowAction?

	/// The opener of no window yet.
	public init() {}
}
