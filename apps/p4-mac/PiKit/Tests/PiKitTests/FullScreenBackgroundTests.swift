// The full-screen bar's background (FullScreenBar.swift, `FullScreenBackground`), on a window holding AppKit's own
// `NSTitlebarBackgroundView`: hidden in the transparent mode, shown in the opaque one, hidden again on a switch back
// (the Debug menu switches live), also when AppKit showed it again or put a new one in its place (both measured in the
// spike); a bar without it is left alone.
import AppKit
import Testing
@testable import PiKit

@Suite @MainActor struct FullScreenBackgroundTests {
	/// A window standing in for the bar's, with AppKit's background view in it.
	private func bar() throws -> (NSWindow, NSView) {
		let viewClass = try #require(NSClassFromString("NSTitlebarBackgroundView") as? NSView.Type)
		let window = NSWindow(contentRect: CGRect(x: 0, y: 0, width: 400, height: 32), styleMask: [], backing: .buffered, defer: true)
		let background = viewClass.init(frame: CGRect(x: 0, y: 0, width: 400, height: 32))
		window.contentView?.addSubview(background)
		return (window, background)
	}

	@Test func theBackgroundFollowsTheModeBothWays() throws {
		let (window, background) = try bar()
		let follower = FullScreenBackground()
		follower.follow(.transparent, bar: window)
		#expect(background.isHidden)
		follower.follow(.opaque, bar: window)
		#expect(!background.isHidden)
		follower.follow(.transparent, bar: window)
		#expect(background.isHidden, "hidden again after a switch back")
		// AppKit showing it again is undone at the next frame.
		background.isHidden = false
		follower.follow(.transparent, bar: window)
		#expect(background.isHidden)
		// AppKit putting a new one in its place (on a reveal): hidden too, and shown with the opaque mode.
		background.removeFromSuperview()
		let viewClass = try #require(NSClassFromString("NSTitlebarBackgroundView") as? NSView.Type)
		let replacement = viewClass.init(frame: CGRect(x: 0, y: 0, width: 400, height: 32))
		window.contentView?.addSubview(replacement)
		follower.follow(.transparent, bar: window)
		#expect(replacement.isHidden)
		follower.follow(.opaque, bar: window)
		#expect(!replacement.isHidden)
	}

	@Test func aBarWithoutItIsLeftAlone() throws {
		let window = NSWindow(contentRect: CGRect(x: 0, y: 0, width: 400, height: 32), styleMask: [], backing: .buffered, defer: true)
		let content = try #require(window.contentView)
		// Views of other classes, the bar's own effect view among them: none is the background, so neither mode changes
		// one, shown or hidden.
		let shown = [NSView(), NSVisualEffectView()]
		let hidden = NSView()
		hidden.isHidden = true
		for view in shown + [hidden] { content.addSubview(view) }
		let follower = FullScreenBackground()
		follower.follow(.transparent, bar: window)
		#expect(shown.allSatisfy { !$0.isHidden })
		#expect(hidden.isHidden)
		follower.follow(.opaque, bar: window)
		#expect(shown.allSatisfy { !$0.isHidden })
		#expect(hidden.isHidden)
	}
}
