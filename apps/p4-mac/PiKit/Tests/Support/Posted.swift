// AppKit's notifications as the tests post them, shared by the window tests: one that starts something AppKit itself
// follows (a full-screen transition, a sheet, a menu's tracking) is ended by the test that posted it, in a `defer`.
// Left open, AppKit took the app's later left mouse-downs before some local monitors saw them (measured: a
// `willEnterFullScreen` left open made TitlebarDragTests' press through `NSApp.sendEvent` reach no drag in about half
// the runs, by the monitors' order).

import AppKit

/// A notification the test posted, and what ends what it started.
@MainActor
struct Posted {
	/// The notification ending what the post started; none for one that starts nothing.
	fileprivate let ending: Notification.Name?
	fileprivate let object: AnyObject?

	/// Posts the ending, if the notification started something.
	func end() {
		if let ending { NotificationCenter.default.post(name: ending, object: object) }
	}
}

/// Posts `name` for `object` and gives what ends it, for the test's `defer`.
@MainActor
func postNotification(_ name: Notification.Name, object: AnyObject?) -> Posted {
	NotificationCenter.default.post(name: name, object: object)
	return Posted(ending: ending(of: name), object: object)
}

/// The notification ending what `name` starts, if it starts something AppKit follows.
private func ending(of name: Notification.Name) -> Notification.Name? {
	switch name {
	case NSWindow.willEnterFullScreenNotification: NSWindow.didEnterFullScreenNotification
	case NSWindow.willExitFullScreenNotification: NSWindow.didExitFullScreenNotification
	case NSWindow.willBeginSheetNotification: NSWindow.didEndSheetNotification
	case NSMenu.didBeginTrackingNotification: NSMenu.didEndTrackingNotification
	default: nil
	}
}
