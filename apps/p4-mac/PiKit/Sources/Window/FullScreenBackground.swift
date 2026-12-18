// The bar with the window buttons over a full-screen window, kept see-through (owner, ERNDL-1084). Windowed, the title
// bar is part of the page's window, see-through, and its empty parts pass clicks to the page. In full screen AppKit
// moves the bar into a window of its own above the page, which stays (its window buttons shown while the menu bar is)
// and takes every click in its row (measured). The page keeps its top bar in the bar's row there too: the bar's
// background is hidden (here, the one dependency on macOS internals), and the clicks on the page's part of the row are
// passed on to the page (FullScreenClickForwarder.swift, public API).

import AppKit

/// The background the full-screen bar's window paints over the page's top bar, hidden.
///
/// It paints one even with a transparent title bar (measured: alpha 1), and no public API turns it off, so the view is
/// found by its class name, `NSTitlebarBackgroundView`, in the window that holds the window buttons: the one
/// private-structure dependency (ERNDL-1084). A macOS that renames it leaves the bar opaque, nothing worse. AppKit shows
/// it again each time the bar comes on screen, maybe as a new view (measured in the spike), so the bar window's small
/// tree is walked on every update while in full screen.
@MainActor
enum FullScreenBackground {
	/// Hides the backgrounds of the full-screen bar's window `bar`.
	static func hide(in bar: NSWindow) {
		guard let backgroundClass else { return }
		hide(backgroundClass, in: bar.contentView?.superview ?? bar.contentView)
	}

	/// AppKit's class of the background, if this macOS has it: looked up once, not per view and frame.
	private static let backgroundClass: AnyClass? = NSClassFromString("NSTitlebarBackgroundView")

	/// Hides every view of `backgroundClass` in the tree of `view`: one AppKit replaced may still be there.
	private static func hide(_ backgroundClass: AnyClass, in view: NSView?) {
		guard let view else { return }
		if type(of: view) == backgroundClass {
			if !view.isHidden { view.isHidden = true }
			return
		}
		for sub in view.subviews { hide(backgroundClass, in: sub) }
	}
}
