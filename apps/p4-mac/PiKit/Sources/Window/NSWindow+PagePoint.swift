// Points of the page (the content view's, from its top-left corner) as the window's and the screen's, and back.

import AppKit

extension NSWindow {
	/// A point in this window's coordinates as a point of the page: the content view's, from its top-left corner.
	func pagePoint(_ point: NSPoint) -> CGPoint? {
		guard let content = contentView else { return nil }
		var local = content.convert(point, from: nil)
		if !content.isFlipped { local.y = content.bounds.height - local.y }
		return local
	}

	/// A point of the screen as a point of the page.
	func pagePoint(ofScreen point: NSPoint) -> CGPoint? {
		pagePoint(convertPoint(fromScreen: point))
	}

	/// `point` of the page in this window's coordinates.
	func windowPoint(ofPage point: CGPoint) -> CGPoint? {
		guard let content = contentView else { return nil }
		let local = content.isFlipped ? point : CGPoint(x: point.x, y: content.bounds.height - point.y)
		return content.convert(local, to: nil)
	}

	/// `point` of the page on the screen.
	func screenPoint(ofPage point: CGPoint) -> CGPoint? {
		windowPoint(ofPage: point).map(convertPoint(toScreen:))
	}
}
