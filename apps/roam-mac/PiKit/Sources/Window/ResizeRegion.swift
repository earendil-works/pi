// Whether a press at a point of the page resizes the window: the strip along its edges and the larger patches at its
// corners where AppKit starts a resize, inside its frame (measured on macOS 27.2: 3 points deep along an edge, about 16
// along each side of a corner). The titlebar area reaches the window's top edge, and on the right its corner too, so a
// press there is the window's resize, never the window's drag or the page's.
//
// AppKit has no public API for the region. Its own hit test says it: the window's frame view (the content view's
// superview) answers itself for a point in the region, which no view of the content covers, and a view of its own or
// the content elsewhere (measured against `_resizeDirectionForMouseLocation:`, point by point over a corner).

import AppKit

extension NSWindow {
	/// Whether a press at `point` of the page (the content view's, from its top-left corner) starts AppKit's resize of
	/// the window.
	func resizeRegion(at point: CGPoint) -> Bool {
		// The frame view is the window's top view: its hit test takes the window's coordinates.
		guard styleMask.contains(.resizable), let frameView = contentView?.superview,
			let inWindow = windowPoint(ofPage: point)
		else { return false }
		return frameView.hitTest(inWindow) === frameView
	}
}
