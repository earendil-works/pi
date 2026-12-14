// The app's delegate: it holds the move to Applications (AppMove.swift), the start of the Pi the app shows
// (LocalPi.swift) and the app's updater (Updater.swift, ERNDL-1383) for the app's life, and runs the launch's steps in
// their order once the app finished launching (ERNDL-1198: at launch, Q5), where the move's alert can show: first the
// move; then, unless the app moved and quits, the updater's start, only where the app stays unasked (a writable volume:
// from a read-only one Sparkle cannot replace the app, yet a failed check counts as its last), and the Pi's start.

import AppKit

/// The app's delegate: the move to Applications, the start of the Pi and the updater, for the app's life.
@MainActor
public final class PiAppDelegate: NSObject, NSApplicationDelegate {
	/// The start of the Pi the app shows, which its windows share.
	public let localPi: LocalPi
	/// The move to Applications, which the windows' covers say.
	public let appMove: AppMove
	/// The app's updater; none in a build with no feed (Debug, a local package).
	public let updater: Updater?

	/// The delegate of the app: its Pi, its move to Applications and its updater, of the main bundle.
	public override convenience init() {
		self.init(localPi: .forApp(), appMove: AppMove(), updater: Updater(bundle: .main))
	}

	/// The delegate running the launch with `localPi`, `appMove` and `updater`.
	init(localPi: LocalPi, appMove: AppMove, updater: Updater?) {
		self.localPi = localPi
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
	/// unless the app moved and quits, the updater's start and the Pi's.
	func launch(_ bundle: URL, readOnly: Bool) {
		appMove.atLaunch(bundle, readOnly: readOnly) { [localPi, updater] stay in
			switch stay {
			case .notNeeded:
				updater?.start()
			case .declined, .failed:
				// Still on the read-only volume.
				break
			}
			localPi.startAsked()
		}
	}
}
