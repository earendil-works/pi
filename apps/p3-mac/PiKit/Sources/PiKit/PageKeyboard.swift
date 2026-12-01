// The keyboard while the page is covered (the cover hides a document that is loading, or whose bridge speaks another
// version): the web view does not keep it, so a key pressed then edits or activates nothing the person cannot see
// (Astra, review round 16; the Windows app's `HoldKeyboard`). As the cover comes up the web view gives the keyboard to
// the window if it had it; a key while covered takes it from the web view again first (Tab may have moved it there,
// keyboard navigation through the window's views). Once the page is shown again the web view gets the keyboard back
// if the cover took it, else the focus stays where it is (a page shown for the first time is not focused).
import AppKit
import WebKit

@MainActor
final class PageKeyboard {
	private weak var window: NSWindow?
	private var monitor: MouseMonitor?
	/// Whether the page is on screen.
	private var shown = false
	/// Whether the cover took the keyboard from the web view.
	private var held = false

	/// Holds the keyboard from `window`'s web view while the page is covered.
	init(window: NSWindow) {
		self.window = window
		monitor = MouseMonitor(.keyDown) { [weak self] event in
			guard let self else { return event }
			return self.handle(event)
		}
	}

	/// The monitor's look at a key: while covered, the web view gives the keyboard up before the key is dispatched.
	func handle(_ event: NSEvent) -> NSEvent? {
		hold()
		return event
	}

	/// Stops holding the keyboard.
	func stop() {
		monitor?.stop()
	}

	/// The page shown or covered now.
	func follow(shown: Bool) {
		guard shown != self.shown else { return }
		self.shown = shown
		if shown { giveBack() } else { hold() }
	}

	/// While covered: the web view gives the keyboard to the window if it has it.
	private func hold() {
		guard !shown, let window, let page = window.contentView?.pageView,
			let responder = window.firstResponder as? NSView, responder === page || responder.isDescendant(of: page)
		else { return }
		window.makeFirstResponder(nil)
		held = true
	}

	/// Shown: the web view gets the keyboard back if the cover took it.
	private func giveBack() {
		guard held, let window, let page = window.contentView?.pageView else { return }
		held = false
		window.makeFirstResponder(page)
	}
}

extension NSView {
	/// The web view in this view, if any.
	var pageView: WKWebView? {
		if let web = self as? WKWebView { return web }
		return subviews.lazy.compactMap(\.pageView).first
	}
}
