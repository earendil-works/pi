// The keyboard while the page is covered (the cover hides a document that is loading, or whose bridge speaks another
// version): the web view does not keep it, so a key pressed then edits or activates nothing the person cannot see
// (Astra, review round 16; the Windows app's `HoldKeyboard`). The cover holds it instead: a view of its own, which
// takes key downs silently (Opus, review round 17: with no responder each key beeped) and keeps keyboard navigation
// from moving on into the page, and which is no key view itself (Opus and Astra, review round 18: in the loop it took
// the keys of a shown page); key equivalents still reach the menus first. The window's first responder is
// followed, not the keys: whenever the web view becomes it while covered (the page focusing a field, any way AppKit
// gives it back), the cover takes the keyboard again (Astra, review round 17: a modifier or a key's release is no key
// down), also when it already had it as the window was attached (the cover's state applies at once: Astra, review round
// 18). Once the page is shown the web view gets the keyboard back if the cover still holds it (focus moved elsewhere
// meanwhile stays there: Astra, review round 17); else the focus stays where it is. A web view takes the keyboard as it
// enters its window, so the first cover takes it and the first show gives it to the page.

import AppKit
import WebKit

@MainActor
final class PageKeyboard {
	private weak var window: NSWindow?
	/// Whether a web view in the window is the page's (a docked Web Inspector is one too: Opus, review round 19).
	private let isPage: (WKWebView) -> Bool
	private var observation: NSKeyValueObservation?
	/// What holds the keyboard while the page is covered.
	private let holder = Holder()
	/// Whether the page is on screen; none before the first `follow`, which applies whichever it is.
	private var shown: Bool?

	/// Holds the keyboard from the web view of `window` that `isPage` says is the page's while the page is covered.
	init(window: NSWindow, isPage: @escaping (WKWebView) -> Bool) {
		self.window = window
		self.isPage = isPage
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
		guard shown == false, let window, let page = window.contentView?.webView(where: isPage),
			let responder = window.firstResponder as? NSView, responder === page || responder.isDescendant(of: page)
		else { return }
		window.makeFirstResponder(holder)
	}

	/// Shown: the web view gets the keyboard back if the cover took it and still holds it.
	private func giveBack() {
		guard let window, window.firstResponder === holder, let page = window.contentView?.webView(where: isPage) else {
			return
		}
		window.makeFirstResponder(page)
	}

	/// A view of no size that takes the keyboard and its key downs, silently.
	private final class Holder: NSView {
		override var acceptsFirstResponder: Bool { true }
		// Out of keyboard navigation while the page is shown.
		override var canBecomeKeyView: Bool { false }
		override func keyDown(with event: NSEvent) {}
	}
}

extension NSView {
	/// The web view in this view that `matches`, if any.
	func webView(where matches: (WKWebView) -> Bool) -> WKWebView? {
		if let web = self as? WKWebView, matches(web) { return web }
		for view in subviews {
			if let web = view.webView(where: matches) { return web }
		}
		return nil
	}
}
