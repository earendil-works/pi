// The full-screen bar's background (FullScreenBar.swift, `FullScreenBackground`), on a window holding AppKit's own
// `NSTitlebarBackgroundView`: hidden in the transparent mode, shown in the opaque one, hidden again on a switch back
// (the Debug menu switches live), also when AppKit showed it again or put a new one beside it or in its place, and all
// shown again in the opaque mode; a bar without it is left alone.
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
		// AppKit putting a new one beside it (on a reveal): hidden too, and both shown with the opaque mode.
		let viewClass = try #require(NSClassFromString("NSTitlebarBackgroundView") as? NSView.Type)
		let replacement = viewClass.init(frame: CGRect(x: 0, y: 0, width: 400, height: 32))
		window.contentView?.addSubview(replacement)
		follower.follow(.transparent, bar: window)
		#expect(replacement.isHidden)
		follower.follow(.opaque, bar: window)
		#expect(!replacement.isHidden && !background.isHidden)
		// One in its place.
		background.removeFromSuperview()
		follower.follow(.transparent, bar: window)
		#expect(replacement.isHidden)
	}

	@Test func aBarWithoutItIsLeftAlone() {
		let window = NSWindow(contentRect: CGRect(x: 0, y: 0, width: 400, height: 32), styleMask: [], backing: .buffered, defer: true)
		let follower = FullScreenBackground()
		follower.follow(.transparent, bar: window)
		follower.follow(.opaque, bar: window)
		#expect(window.contentView?.subviews.allSatisfy { !$0.isHidden } == true)
	}
}
