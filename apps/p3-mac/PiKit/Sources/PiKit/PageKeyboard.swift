// The keyboard while the page is covered (the cover hides a document that is loading, or whose bridge speaks another
// version): the web view does not keep it, so a key pressed then edits or activates nothing the person cannot see
// (Astra, review round 16; the Windows app's `HoldKeyboard`). The cover holds it instead: a view of its own, which
// takes the keys silently (Opus, review round 17: with no responder each key beeped) and keeps keyboard navigation
// from moving on into the page; key equivalents still reach the menus first. The window's first responder is
// followed, not the keys: whenever the web view becomes it while covered (the page focusing a field, any way AppKit
// gives it back), the cover takes the keyboard again (Astra, review round 17: a modifier or a key's release is no key
// down). Once the page is shown the web view gets the keyboard back if the cover took it and still holds it (focus
// moved elsewhere meanwhile stays there: Astra, review round 17); else the focus stays where it is (a page shown for
// the first time is not focused).
import AppKit
import WebKit

@MainActor
final class PageKeyboard {
	private weak var window: NSWindow?
	private var observation: NSKeyValueObservation?
	/// What holds the keyboard while the page is covered.
	private let holder = Holder()
	/// Whether the page is on screen.
	private var shown = false
	/// Whether the cover took the keyboard from the web view.
	private var held = false

	/// Holds the keyboard from `window`'s web view while the page is covered.
	init(window: NSWindow) {
		self.window = window
		window.contentView?.addSubview(holder)
		observation = window.observe(\.firstResponder) { [weak self] _, _ in
			MainActor.assumeIsolated { self?.hold() }
		}
	}

	/// Stops holding the keyboard.
	func stop() {
		observation?.invalidate()
		holder.removeFromSuperview()
	}

	/// The page shown or covered now.
	func follow(shown: Bool) {
		guard shown != self.shown else { return }
		self.shown = shown
		if shown { giveBack() } else { hold() }
	}

	/// While covered: the cover takes the keyboard if the web view has it.
	private func hold() {
		guard !shown, let window, let page = window.contentView?.pageView,
			let responder = window.firstResponder as? NSView, responder === page || responder.isDescendant(of: page)
		else { return }
		window.makeFirstResponder(holder)
		held = true
	}

	/// Shown: the web view gets the keyboard back if the cover took it and still holds it.
	private func giveBack() {
		guard held else { return }
		held = false
		guard let window, window.firstResponder === holder, let page = window.contentView?.pageView else { return }
		window.makeFirstResponder(page)
	}

	/// A view of no size that takes the keyboard and every key, silently.
	private final class Holder: NSView {
		override var acceptsFirstResponder: Bool { true }
		// Out of keyboard navigation while the page is shown.
		override var canBecomeKeyView: Bool { false }
		override func keyDown(with event: NSEvent) {}
		override func keyUp(with event: NSEvent) {}
	}
}

extension NSView {
	/// The web view in this view, if any.
	var pageView: WKWebView? {
		if let web = self as? WKWebView { return web }
		return subviews.lazy.compactMap(\.pageView).first
	}
}
