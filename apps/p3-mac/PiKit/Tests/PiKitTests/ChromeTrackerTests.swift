// The window's tracker (ChromeTracker.swift): a window attached before it is on screen is measured as it will show
// (being ordered in sends no resize); a full-screen transition belongs to the window it began in, so a window the
// tracker follows next, neither in full screen nor on its way there, gets no display link; a fade of the window buttons
// under way at the last event is followed to its end.
import AppKit
import QuartzCore
import Testing
@testable import PiKit

@Suite @MainActor struct ChromeTrackerTests {
	/// A content view that counts the display links made for it.
	private final class CountingView: NSView {
		var displayLinks = 0

		override func displayLink(target: Any, selector: Selector) -> CADisplayLink {
			displayLinks += 1
			return super.displayLink(target: target, selector: selector)
		}
	}

	/// A titled window whose content view counts its display links.
	private func window() -> (NSWindow, CountingView) {
		let window = NSWindow(
			contentRect: CGRect(x: 0, y: 0, width: 480, height: 360), styleMask: [.titled], backing: .buffered, defer: false)
		let view = CountingView(frame: window.contentView!.bounds)
		window.contentView = view
		return (window, view)
	}

	@Test func aWindowFollowedAfterOneLeftMidTransitionToFullScreenGetsNoDisplayLink() {
		// Astra, review round 1.
		_ = NSApplication.shared
		let tracker = ChromeTracker()
		defer { tracker.detach() }
		let (first, firstView) = window()
		tracker.attach(first)
		NotificationCenter.default.post(name: NSWindow.willEnterFullScreenNotification, object: first)
		#expect(firstView.displayLinks == 1, "the transition is followed frame by frame")
		tracker.detach()
		let (next, nextView) = window()
		tracker.attach(next)
		#expect(nextView.displayLinks == 0)
	}

	@Test func aWindowAttachedBeforeItIsOnScreenIsMeasuredAsItWillShow() {
		// Astra, review round 2: the page drew under the window buttons until a resize.
		_ = NSApplication.shared
		let window = NSWindow(
			contentRect: CGRect(x: 0, y: 0, width: 480, height: 360),
			styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView], backing: .buffered, defer: false)
		let tracker = ChromeTracker()
		defer {
			tracker.detach()
			window.orderOut(nil)
		}
		tracker.attach(window)
		let before = tracker.current
		window.orderFront(nil)
		tracker.update()
		#expect(tracker.current?.titlebarArea.height ?? 0 > 0)
		#expect(tracker.current?.regions.count == 1)
		#expect(before == tracker.current)
	}

	@Test func aFadeUnderWayAtTheLastEventIsFollowedToItsEnd() async throws {
		// Opus, review round 6: the exit from full screen ends with an event that stops the display link, maybe
		// mid-fade; the page's top bar then stayed under the window buttons until the next resize.
		_ = NSApplication.shared
		let window = NSWindow(
			contentRect: CGRect(x: 0, y: 0, width: 480, height: 360),
			styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView], backing: .buffered, defer: false)
		window.titlebarAppearsTransparent = true
		window.orderFront(nil)
		let tracker = ChromeTracker()
		defer {
			tracker.detach()
			window.orderOut(nil)
		}
		tracker.attach(window)
		let settled = try #require(tracker.current?.titlebarArea.minX)
		// The window buttons fading in, as macOS fades them over a full-screen window; the last event mid-fade.
		let buttons = try #require(window.standardWindowButton(.closeButton)?.superview)
		buttons.wantsLayer = true
		let fade = CABasicAnimation(keyPath: "opacity")
		// From nearly opaque (Astra, review round 7: a threshold on how opaque they are stopped one frame early).
		fade.fromValue = 0.993
		fade.toValue = 1
		// Long enough to be mid-way at the event also on a busy machine (the UI tests' run).
		fade.duration = 2
		try #require(buttons.layer).add(fade, forKey: "fade")
		CATransaction.flush()
		try await Task.sleep(for: .milliseconds(100))
		tracker.update()
		#expect(try #require(tracker.current?.titlebarArea.minX) < settled, "mid-fade the area makes room in step")
		// The fade ends with no event after it; a busy main thread may delay the frames.
		let deadline = ContinuousClock.now + .seconds(8)
		while tracker.current?.titlebarArea.minX != settled, ContinuousClock.now < deadline {
			try await Task.sleep(for: .milliseconds(50))
		}
		#expect(tracker.current?.titlebarArea.minX == settled, "the area once the fade ended")
	}
}
