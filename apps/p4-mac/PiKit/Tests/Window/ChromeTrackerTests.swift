// The window's tracker (ChromeTracker.swift): a window attached before it is on screen is measured as it will show
// (being ordered in sends no resize); a full-screen transition belongs to the window it began in, so a window the
// tracker follows next, neither in full screen nor on its way there, gets no display link; a fade of the window buttons
// under way at the last event is followed frame by frame, to its end, and no longer after it. Each change is reported
// once, a window followed again after `detach` from anew; a defaults change and a change of the content's layout with
// no resize measure the window again. The Pi switcher's toolbar item is a region, the titlebar area after it, and a
// change of its frame alone (its width follows the Pi's name) measures the window again. The window's bar has Back and
// Forward first, after the window buttons, then Home, then the switcher: each a region in that order, the titlebar
// area after the switcher. Downloads comes at the bar's trailing end once the app has a download: a region last, the
// titlebar area ending before it, the window measured again as it comes and as it goes.

import AppKit
import QuartzCore
import SwiftUI
import Testing
import WebKit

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
			let transition = postNotification(NSWindow.willEnterFullScreenNotification, object: first)
			defer { transition.end() }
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

		/// A window with the window buttons over a full-size content view, as the app's, not on screen.
		private func windowWithButtons() -> NSWindow {
			_ = NSApplication.shared
			return NSWindow(
				contentRect: CGRect(x: 0, y: 0, width: 480, height: 360),
				styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView], backing: .buffered,
				defer: false)
		}

		/// A tracker following `window`, and the safe areas it reported so far.
		private func following(_ window: NSWindow) -> (ChromeTracker, () -> [SafeAreas]) {
			let tracker = ChromeTracker()
			var reported: [SafeAreas] = []
			tracker.onChange = { reported.append($0) }
			tracker.attach(window)
			return (tracker, { reported })
		}

		@Test func `each change is reported once, and a measurement with no change not at all`() {
			let window = windowWithButtons()
			let (tracker, reported) = following(window)
			defer { tracker.detach() }
			#expect(reported().count == 1, "the first measurement")
			tracker.update()
			#expect(reported().count == 1)
			// Both the resize and the content's layout tell of it.
			window.setContentSize(CGSize(width: 640, height: 360))
			#expect(reported().count == 2)
			#expect(reported().last?.titlebarArea.maxX == 640)
		}

		@Test func `a window followed again after detach is reported again, also unchanged`() {
			let window = windowWithButtons()
			let (tracker, reported) = following(window)
			defer { tracker.detach() }
			tracker.detach()
			tracker.attach(window)
			#expect(reported().count == 2)
			#expect(reported().first == reported().last)
		}

		@Test func `a defaults change measures the window again`() async throws {
			// The Debug menu's full-screen bar is a default; any default changing measures anew, here a key of the
			// test's own, so the value changes whatever the domain held.
			let window = windowWithButtons()
			let (tracker, reported) = following(window)
			defer { tracker.detach() }
			// The buttons drawn half opaque: nothing tells of it.
			try #require(window.standardWindowButton(.closeButton)?.superview).alphaValue = 0.5
			try #require(reported().count == 1)
			let defaults = UserDefaults.standard.volatileDomain(forName: UserDefaults.argumentDomain)
			UserDefaults.standard.setVolatileDomain(
				defaults.merging(["ChromeTrackerTests-\(UUID())": true]) { $1 },
				forName: UserDefaults.argumentDomain)
			defer { UserDefaults.standard.setVolatileDomain(defaults, forName: UserDefaults.argumentDomain) }
			try await until("measured again") { reported().count == 2 }
		}

		@Test func `a change of the content's layout with no resize measures the window again`() throws {
			// A toolbar makes the title bar taller and moves the window buttons, the window's frame as it was.
			let window = windowWithButtons()
			let (tracker, reported) = following(window)
			defer { tracker.detach() }
			let frame = window.frame
			let layout = window.contentLayoutRect
			window.toolbar = NSToolbar()
			try #require(window.frame == frame)
			try #require(window.contentLayoutRect != layout)
			// Reported as AppKit lays the bar out, ending where a tracker attached now measures it.
			let (now, _) = following(window)
			defer { now.detach() }
			#expect(reported().count > 1)
			#expect(reported().last == now.current)
		}

		/// The frame of `view` in the content view of `window`, from its top-left corner, as the page measures.
		private func pageRect(of view: NSView, in window: NSWindow) throws -> CGRect {
			let content = try #require(window.contentView)
			var rect = content.convert(view.convert(view.bounds, to: nil), from: nil)
			if !content.isFlipped { rect.origin.y = content.bounds.height - rect.maxY }
			return rect.quantized
		}

		@Test func `the switcher's toolbar item is a region, the titlebar area after it, and its frame followed`()
			async throws
		{
			// The app's switcher in a SwiftUI toolbar, its Pi named by a directory the test changes.
			let source = StandInSource(.loaded([.standIn("dev")]))
			let directory = PiDirectory(sources: [source])
			let window = windowWithButtons()
			let host = NSHostingController(
				rootView: Color.clear
					.toolbar {
						ToolbarItem(placement: .navigation) {
							PiSwitcher(value: .constant(PiWindow.Value(pi: .local(name: "dev"))))
						}
						ToolbarSpacer(.flexible)
					}
					.toolbar(removing: .title)
					.environment(directory))
			host.sceneBridgingOptions = [.toolbars]
			window.contentViewController = host
			window.setContentSize(CGSize(width: 800, height: 400))
			window.orderBack(nil)
			defer {
				window.orderOut(nil)
				window.contentViewController = nil
			}
			let (tracker, reported) = following(window)
			defer { tracker.detach() }
			try await until("the item laid out and measured") {
				guard let item = window.toolbarItemView(holding: .piSwitcher), item.frame.width > 0 else {
					return false
				}
				return try tracker.current?.regions.last?.rect == pageRect(of: item, in: window)
			}
			let item = try #require(window.toolbarItemView(holding: .piSwitcher))
			let switcher = try pageRect(of: item, in: window)
			#expect(tracker.current?.regions.map(\.id) == ["window-controls", "pi-switcher"])
			#expect(tracker.current?.titlebarArea.minX == switcher.maxX + SafeAreas.gap)
			// Its width alone changes, with a longer name: no resize, no layout change of the content.
			source.listing = .loaded([
				Pi(
					id: .local(name: "dev"), name: "a much longer name", state: .running,
					routes: Pi.standIn("dev").routes)
			])
			try await until("measured again as AppKit laid it out") {
				guard let item = window.toolbarItemView(holding: .piSwitcher),
					try pageRect(of: item, in: window).width > switcher.width
				else {
					return false
				}
				return try reported().last?.regions.last?.rect == pageRect(of: item, in: window)
			}
			let wider = try pageRect(of: try #require(window.toolbarItemView(holding: .piSwitcher)), in: window)
			#expect(reported().last?.titlebarArea.minX == wider.maxX + SafeAreas.gap)
		}

		@Test
		func `the window's bar has Back and Forward first, then Home, then the switcher, each a region in that order`()
			async throws
		{
			let directory = PiDirectory(sources: [StandInSource(.loaded([.standIn("dev")]))])
			let window = windowWithButtons()
			let host = NSHostingController(
				rootView: Color.clear
					.toolbar {
						WindowToolbar(
							windowPage: WindowPage(), value: .constant(PiWindow.Value(pi: .local(name: "dev"))),
							downloads: nil)
					}
					.toolbar(removing: .title)
					.environment(directory))
			host.sceneBridgingOptions = [.toolbars]
			window.contentViewController = host
			window.setContentSize(CGSize(width: 800, height: 400))
			window.orderBack(nil)
			defer {
				window.orderOut(nil)
				window.contentViewController = nil
			}
			let (tracker, _) = following(window)
			defer { tracker.detach() }
			try await until("all laid out and measured") {
				tracker.current?.regions.count == 4 && tracker.current?.regions.allSatisfy { $0.rect.width > 0 } == true
			}
			let regions = try #require(tracker.current?.regions)
			#expect(regions.map(\.id) == ["window-controls", "back-forward", "home", "pi-switcher"])
			let backForward = try pageRect(of: try #require(window.toolbarItemView(holding: .backForward)), in: window)
			let home = try pageRect(of: try #require(window.toolbarItemView(holding: .home)), in: window)
			#expect(regions[1].rect == backForward)
			#expect(regions[2].rect == home)
			#expect(regions[0].rect.maxX < backForward.minX)
			#expect(backForward.maxX <= home.minX)
			#expect(home.maxX <= regions[3].rect.minX)
			#expect(tracker.current?.titlebarArea.minX == regions[3].rect.maxX + SafeAreas.gap)
		}

		@Test func `Downloads comes at the bar's trailing end with a download, the titlebar area ending before it`()
			async throws
		{
			let directory = PiDirectory(sources: [StandInSource(.loaded([.standIn("dev")]))])
			let folder = FileManager.default.temporaryDirectory.appending(path: "downloads-\(UUID().uuidString)")
			defer { try? FileManager.default.removeItem(at: folder) }
			let downloads = Downloads(folder: folder, finished: { _ in })
			let window = windowWithButtons()
			let host = NSHostingController(
				rootView: Color.clear
					.toolbar {
						WindowToolbar(
							windowPage: WindowPage(), value: .constant(PiWindow.Value(pi: .local(name: "dev"))),
							downloads: downloads)
					}
					.toolbar(removing: .title)
					.environment(directory))
			host.sceneBridgingOptions = [.toolbars]
			window.contentViewController = host
			window.setContentSize(CGSize(width: 800, height: 400))
			window.orderBack(nil)
			defer {
				window.orderOut(nil)
				window.contentViewController = nil
			}
			let (tracker, _) = following(window)
			defer { tracker.detach() }
			try await until("the bar laid out and measured") {
				tracker.current?.regions.count == 4 && tracker.current?.regions.allSatisfy { $0.rect.width > 0 } == true
			}
			#expect(tracker.current?.titlebarAreaInsetRight == 0, "nothing at the trailing end yet")
			await downloads.started(
				try #require(URL(string: "data:text/plain,hi")), in: WKWebView(frame: .zero, configuration: .init()))
			try await until("Downloads laid out and measured") {
				guard let item = window.toolbarItemView(holding: .downloads), item.frame.width > 0 else { return false }
				return try tracker.current?.regions.last?.rect == pageRect(of: item, in: window)
			}
			let button = try pageRect(of: try #require(window.toolbarItemView(holding: .downloads)), in: window)
			let areas = try #require(tracker.current)
			#expect(areas.regions.map(\.id) == ["window-controls", "back-forward", "home", "pi-switcher", "downloads"])
			#expect(areas.titlebarArea.maxX == button.minX - SafeAreas.gap)
			#expect(areas.titlebarAreaInsetRight == 800 - button.minX + SafeAreas.gap)
			try await until("the download ended") { downloads.canClear }
			downloads.clear()
			try await until("measured again without it") {
				tracker.current?.regions.count == 4 && tracker.current?.titlebarAreaInsetRight == 0
			}
		}
	}
}
