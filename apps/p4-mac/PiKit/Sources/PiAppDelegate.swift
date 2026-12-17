// The app's delegate: it holds the move to Applications (AppMove.swift), the start of the default Pi (LocalPi.swift),
// the directory of Pis (PiDirectory.swift: This Mac's and the default Pi's Radius account's), the app's downloads
// (Downloads.swift) and the app's updater (Updater.swift) for the app's life, and runs the launch's steps in their order
// once the app finished launching, where the move's alert can show: first the move; then, unless the app moved and
// quits, the updater's start, only where the app stays unasked (a writable volume: from a read-only one Sparkle cannot
// replace the app, yet a failed check counts as its last), the Pi's start and the directory's first refresh (nothing
// lists Pis before: from a disk image it would copy the runtime before the move). It gives the Dock its menu of Pis
// (PiMenuContent.swift): a pick brings forward a window showing that Pi, else opens one (HIG, Dock menus); with ⌥, a new
// one. AppKit asks for it as the menu opens, which the directory takes as a menu opening (AppKit may tell no menu's
// tracking for the Dock's).

import AppKit
import SwiftUI

/// The app's delegate: the move to Applications, the start of the default Pi, the directory of Pis, the downloads and
/// the updater, for the app's life.
@MainActor
public final class PiAppDelegate: NSObject, NSApplicationDelegate {
	/// The start of the default Pi, which its windows share.
	public let localPi: LocalPi
	/// The Pis the app knows.
	public let directory: PiDirectory
	/// The app's open windows, by their values.
	public let windows = OpenWindows()
	/// The pages' downloads, one list for every window.
	public let downloads = Downloads()
	/// The move to Applications, which the windows' covers say.
	public let appMove: AppMove
	/// The app's updater; none in a build with no feed (Debug, a local package).
	public let updater: Updater?

	/// The delegate of the app: its default Pi, its directory of This Mac's Pis and the default Pi's Radius account's,
	/// its move to Applications and its updater, of the main bundle; the start and This Mac's p4 share one copy of the
	/// runtime.
	public override convenience init() {
		let copies = RuntimeCopies.forApp()
		let payload = RuntimeCopies.payload(in: .main)
		let localPi = LocalPi.forApp(payload: payload, copies: copies)
		let thisMac = ThisMacSource(p4: .forApp(payload: payload, copies: copies, bundle: .main))
		let radius = RadiusSource(defaultPi: localPi.channel)
		self.init(
			localPi: localPi, directory: PiDirectory(sources: [thisMac, radius], localPi: localPi),
			appMove: AppMove(), updater: Updater(bundle: .main))
	}

	/// The delegate running the launch with `localPi`, `directory`, `appMove` and `updater`.
	init(localPi: LocalPi, directory: PiDirectory, appMove: AppMove, updater: Updater?) {
		self.localPi = localPi
		self.directory = directory
		self.appMove = appMove
		self.updater = updater
		super.init()
	}

	/// Runs the launch's steps for the app's own bundle.
	public func applicationDidFinishLaunching(_ notification: Notification) {
		let bundle = Bundle.main.bundleURL
		launch(bundle, readOnly: AppLocation.isReadOnly(bundle))
	}

	/// The launch's steps for the app at `bundle`, on a read-only volume or not (`readOnly`): the move first, then,
	/// unless the app moved and quits, the updater's start, the Pi's and the directory's first refresh.
	func launch(_ bundle: URL, readOnly: Bool) {
		appMove.atLaunch(bundle, readOnly: readOnly) { [localPi, directory, updater] stay in
			switch stay {
			case .notNeeded:
				updater?.start()
			case .declined, .failed:
				// Still on the read-only volume.
				break
			}
			localPi.startAsked()
			directory.launched()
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
			directory: directory, pick: .open(OpenPiAction(openWindow: openWindow, windows: windows), .existingOrNew))
	}
}
