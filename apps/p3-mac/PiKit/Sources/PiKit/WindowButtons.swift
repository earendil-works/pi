// The window's own buttons as drawn: how opaque they are on screen this frame, whether they fade, and whether a press
// at a point of the page is theirs. macOS fades them in and out (over a full-screen window, and back after it), and
// AppKit gives a press to a button at any opacity above none: the page's titlebar area may reach under them while they
// fade (`SafeAreas.measured` eases it), but a press there is the button's, never the page's or the window's drag
// (Astra, review rounds 6 and 7).
import AppKit

extension NSWindow {
	/// The window's buttons: in this window, or in full screen in the bar's own window.
	var windowButtons: [NSButton] {
		[NSWindow.ButtonType.closeButton, .miniaturizeButton, .zoomButton].compactMap { standardWindowButton($0) }
	}

	/// Whether a press at `point` of the page (the content view's, from its top-left corner) goes to one of the
	/// window's buttons: one shown, drawn at all, in a window on screen (or this one), that AppKit's hit test finds
	/// there.
	func windowButton(at point: CGPoint) -> Bool {
		guard let screen = screenPoint(ofPage: point) else { return false }
		return windowButtons.contains { button in
			guard let host = button.window, host === self || host.isVisible, let container = button.superview else {
				return false
			}
			// AppKit's own hit test, its edges as AppKit has them (Astra, review round 9), before the opacity: on each
			// move the drag asks, for each button (Opus, review round 8). A hidden button is hit nowhere.
			let inContainer = container.convert(host.convertPoint(fromScreen: screen), from: nil)
			guard button.hitTest(inContainer) != nil else { return false }
			return !button.isHiddenOrHasHiddenAncestor && button.drawnOpacity > 0
		}
	}

	/// `point` of the page on the screen.
	private func screenPoint(ofPage point: CGPoint) -> CGPoint? {
		guard let content = contentView else { return nil }
		let local = content.isFlipped ? point : CGPoint(x: point.x, y: content.bounds.height - point.y)
		return convertPoint(toScreen: content.convert(local, to: nil))
	}
}

extension NSView {
	/// How opaque the view is on screen now: its window's alpha and every ancestor's opacity as drawn this frame (a
	/// view's `alphaValue` is a fade's end at once, its layer's presentation the value on screen).
	var drawnOpacity: CGFloat {
		var opacity = window?.alphaValue ?? 1
		var node: NSView? = self
		while let current = node {
			opacity *= current.layer?.presentation().map { CGFloat($0.opacity) } ?? current.alphaValue
			node = current.superview
		}
		return opacity
	}

	/// Whether the view or an ancestor fades now: its layer is drawn at another opacity than the one it ends with.
	var isFading: Bool {
		var node: NSView? = self
		while let current = node {
			if let layer = current.layer, let drawn = layer.presentation(), drawn.opacity != layer.opacity { return true }
			node = current.superview
		}
		return false
	}
}
