// The full-screen bar's background (FullScreenBackground.swift), on a window holding AppKit's own
// `NSTitlebarBackgroundView`: hidden, also when AppKit showed it again or put a new one in its place (both measured in
// the spike); a bar without it is left alone.

import AppKit
import Testing

@testable import PiKit

@Suite @MainActor struct FullScreenBackgroundTests {
	/// A window standing in for the bar's, with AppKit's background view in it.
	private func bar() throws -> (NSWindow, NSView) {
		let window = NSWindow(
			contentRect: CGRect(x: 0, y: 0, width: 400, height: 32), styleMask: [], backing: .buffered, defer: true)
		let background = try makeBackground()
		window.contentView?.addSubview(background)
		return (window, background)
	}

	/// A view of AppKit's background class.
	private func makeBackground() throws -> NSView {
		let viewClass = try #require(NSClassFromString("NSTitlebarBackgroundView") as? NSView.Type)
		return viewClass.init(frame: CGRect(x: 0, y: 0, width: 400, height: 32))
	}

	@Test func theBackgroundIsHiddenAlsoWhenAppKitShowsItAgainOrReplacesIt() throws {
		let (window, background) = try bar()
		FullScreenBackground.hide(in: window)
		#expect(background.isHidden)
		// AppKit showing it again is undone at the next frame.
		background.isHidden = false
		FullScreenBackground.hide(in: window)
		#expect(background.isHidden)
		// AppKit putting a new one in its place (on a reveal): hidden too.
		background.removeFromSuperview()
		let replacement = try makeBackground()
		window.contentView?.addSubview(replacement)
		FullScreenBackground.hide(in: window)
		#expect(replacement.isHidden)
	}

	@Test func aBarWithoutItIsLeftAlone() throws {
		let window = NSWindow(
			contentRect: CGRect(x: 0, y: 0, width: 400, height: 32), styleMask: [], backing: .buffered, defer: true)
		let content = try #require(window.contentView)
		// Views of other classes, the bar's own effect view among them: none is the background, so none changes, shown
		// or hidden.
		let shown = [NSView(), NSVisualEffectView()]
		let hidden = NSView()
		hidden.isHidden = true
		for view in shown + [hidden] { content.addSubview(view) }
		FullScreenBackground.hide(in: window)
		#expect(shown.allSatisfy { !$0.isHidden })
		#expect(hidden.isHidden)
	}
}
