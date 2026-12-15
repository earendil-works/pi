// The app's controls in the window's title bar that the page keeps clear of (ChromeTracker.swift), each the page's
// region by its id (SafeAreas.swift), in the bar's order from its leading edge: Back and Forward (PageHistory.swift),
// then the Pi switcher (PiSwitcher.swift). The title bar's layout hosts each in a view of its own beside the title bar
// view (TitleBarLayout.swift), found by its identifier.

import AppKit

/// An app control in the window's title bar that the page keeps clear of.
enum TitleBarControl: String, CaseIterable {
	/// Back and Forward.
	case backForward = "back-forward"
	/// The Pi switcher, named as Radius's shell names its own.
	case piSwitcher = "pi-switcher"

	/// The identifier of its hosting view.
	var identifier: NSUserInterfaceItemIdentifier { NSUserInterfaceItemIdentifier(rawValue) }
}

extension NSWindow {
	/// The hosting view of `control` in the title bar (TitleBarLayout.swift), if the window has one.
	///
	/// The title bar's, so also while the bar lives in a window of its own over a full-screen window.
	func titleBarView(of control: TitleBarControl) -> NSView? {
		standardWindowButton(.closeButton)?.superview?.superview?.subviews.first { $0.identifier == control.identifier }
	}
}
