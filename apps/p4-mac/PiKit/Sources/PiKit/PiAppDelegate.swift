// The app's delegate: it holds the move to Applications (AppMove.swift) and the start of the Pi the app shows
// (LocalPi.swift) for the app's life, and runs them once the app finished launching (ERNDL-1198: at launch, Q5), where
// the move's alert can show: first the move, then, unless the app moved and quits, the start.
import AppKit

@MainActor
public final class PiAppDelegate: NSObject, NSApplicationDelegate {
	/// The start of the Pi the app shows, which its windows share.
	public let localPi = LocalPi.forApp()
	/// The move to Applications, which the windows' covers say.
	public let appMove = AppMove()

	public func applicationDidFinishLaunching(_ notification: Notification) {
		let bundle = Bundle.main.bundleURL
		appMove.atLaunch(bundle, readOnly: AppLocation.isReadOnly(bundle)) { [localPi] in localPi.startAsked() }
	}
}
