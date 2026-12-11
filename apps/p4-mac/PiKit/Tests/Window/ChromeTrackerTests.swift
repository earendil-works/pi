// The window's tracker (ChromeTracker.swift): a window attached before it is on screen is measured as it will show
// (being ordered in sends no resize); a full-screen transition belongs to the window it began in, so a window the
// tracker follows next, neither in full screen nor on its way there, gets no display link; a fade of the window buttons
// under way at the last event is followed frame by frame, to its end, and no longer after it.

import AppKit
import QuartzCore
import Testing

@testable import PiKit

extension OnScreen {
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
				contentRect: CGRect(x: 0, y: 0, width: 480, height: 360), styleMask: [.titled], backing: .buffered,
				defer: false)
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
				styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView], backing: .buffered,
				defer: false)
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

		@Test func aFadeUnderWayAtTheLastEventIsFollowedFrameByFrame() async throws {
			// Opus, review round 6: the exit from full screen ends with an event that stops the display link, maybe
			// mid-fade; the page's top bar then stayed under the window buttons until the next resize. Opus and Astra,
			// review round 10: waiting for the frames failed under load, so the following itself is what is checked.
			_ = NSApplication.shared
			let window = NSWindow(
				contentRect: CGRect(x: 0, y: 0, width: 480, height: 360),
				styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView], backing: .buffered,
				defer: false)
			window.titlebarAppearsTransparent = true
			let view = CountingView(frame: try #require(window.contentView).bounds)
			window.contentView = view
			window.orderFront(nil)
			let tracker = ChromeTracker()
			defer {
				tracker.detach()
				window.orderOut(nil)
			}
			tracker.attach(window)
			let settled = try #require(tracker.current?.titlebarArea.minX)
			#expect(view.displayLinks == 0, "windowed, nothing fading")
			// The window buttons fading in, as macOS fades them over a full-screen window; the last event mid-fade.
			let buttons = try #require(window.standardWindowButton(.closeButton)?.superview)
			buttons.wantsLayer = true
			let layer = try #require(buttons.layer)
			let fade = CABasicAnimation(keyPath: "opacity")
			// Nearly opaque (Astra, review round 7: a threshold on how opaque they are stopped one frame early), held
			// there until the test ends the fade: a later sample of a real fade could round to the settled area (Astra,
			// review round 51).
			fade.fromValue = 0.993
			fade.toValue = 0.993
			fade.duration = 600
			layer.add(fade, forKey: "fade")
			CATransaction.flush()
			// Read once the fade is in the layer's presentation (at once after the flush), not after a fixed sleep: in
			// a full run beside other suites the sleep resumed after a 2 s fade had ended (ERNDL-1084, sign-off run;
			// Opus, review round 51).
			try await until("the fade under way") { (layer.presentation()?.opacity ?? 1) < 1 }
			tracker.update()
			#expect(try #require(tracker.current?.titlebarArea.minX) < settled, "mid-fade the area makes room in step")
			#expect(view.displayLinks == 1, "following the frames requested with no event after this one")
			// The fade's end, as the frame after it reads it.
			layer.removeAnimation(forKey: "fade")
			CATransaction.flush()
			try await until("the fade ended") { (layer.presentation()?.opacity ?? 1) == 1 }
			tracker.update()
			#expect(tracker.current?.titlebarArea.minX == settled)
			// The following stopped with the fade (Opus, review round 11): the next fade starts it anew.
			layer.add(fade, forKey: "fade")
			CATransaction.flush()
			try await until("the fade under way again") { (layer.presentation()?.opacity ?? 1) < 1 }
			tracker.update()
			#expect(view.displayLinks == 2, "following requested anew")
		}
	}
}
