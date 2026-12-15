// The title bar's layout (TitleBarLayout.swift), on a window as the app's (no toolbar, a transparent title bar over a
// full-size content view): the buttons are centred in a 52-point bar, as far from the leading edge as from the top,
// AppKit's spacing kept, and Back and Forward, then the switcher, are centred in the bar after them, each found by its
// identifier; each layout is posted. AppKit lays the title bar out again on an appearance or a title change (measured: back 16 points
// from the top, the zoom button kept there when set from inside AppKit's layout), and all three buttons and the switcher
// are put back in the next layout pass; a switcher that grows is placed again. Detached, the switcher leaves the title
// bar and AppKit's own places come back. In `OnScreen`: AppKit lays out the title bar of a window on screen.

import AppKit
import SwiftUI
import Testing

@testable import PiKit

extension OnScreen {
	@Suite @MainActor struct TitleBarLayoutTests {
		/// A window as the app's, on screen, its title bar laid out by a layout showing `name` as the switcher.
		private func window(switcher name: String = "default") -> (NSWindow, TitleBarLayout<Text, Text>) {
			_ = NSApplication.shared
			let window = NSWindow(
				contentRect: CGRect(x: 0, y: 0, width: 480, height: 360),
				styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView], backing: .buffered,
				defer: false)
			window.titleVisibility = .hidden
			window.titlebarAppearsTransparent = true
			window.orderFront(nil)
			let layout = TitleBarLayout(backForward: Text(verbatim: "‹ ›"), switcher: Text(verbatim: name))
			layout.attach(window)
			return (window, layout)
		}

		/// The frame of `view` in `window`, from its top-left corner.
		private func frame(of view: NSView, in window: NSWindow) -> CGRect {
			let frame = view.convert(view.bounds, to: nil)
			return CGRect(x: frame.minX, y: window.frame.height - frame.maxY, width: frame.width, height: frame.height)
		}

		/// The centres of the window buttons in `window`, from its top-left corner.
		private func buttonCentres(in window: NSWindow) -> [CGPoint] {
			window.windowButtons.map { frame(of: $0, in: window) }.map { CGPoint(x: $0.midX, y: $0.midY) }
		}

		/// Whether the buttons, Back and Forward and the switcher of `window` are where the layout puts them.
		private func laidOut(_ window: NSWindow) throws -> Bool {
			typealias Layout = TitleBarLayout<Text, Text>
			let centres = buttonCentres(in: window)
			let middle = Layout.barHeight / 2
			let backForward = frame(of: try #require(window.titleBarView(of: .backForward)), in: window)
			let switcher = frame(of: try #require(window.titleBarView(of: .piSwitcher)), in: window)
			let zoom = frame(of: try #require(window.standardWindowButton(.zoomButton)), in: window)
			return centres.first == CGPoint(x: middle, y: middle) && centres.allSatisfy { $0.y == middle }
				&& backForward.minX == zoom.maxX + Layout.buttonsGap && backForward.midY.rounded() == middle
				&& switcher.minX == backForward.maxX + Layout.controlsGap && switcher.midY.rounded() == middle
		}

		@Test func `the buttons are centred in the bar, AppKit's spacing kept, and the switcher after them`() throws {
			_ = NSApplication.shared
			let plain = NSWindow(
				contentRect: CGRect(x: 0, y: 0, width: 480, height: 360),
				styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView], backing: .buffered,
				defer: false)
			let appKit = buttonCentres(in: plain)
			let (window, layout) = window()
			defer {
				layout.detach()
				window.orderOut(nil)
			}
			#expect(try laidOut(window))
			let centres = buttonCentres(in: window)
			#expect(centres[1].x - centres[0].x == appKit[1].x - appKit[0].x, "AppKit's spacing")
			#expect(window.titleBarView(of: .piSwitcher)?.identifier == TitleBarControl.piSwitcher.identifier)
		}

		@Test func `each layout is posted with its window`() throws {
			let (window, layout) = window()
			defer {
				layout.detach()
				window.orderOut(nil)
			}
			var posted = 0
			let token = NotificationCenter.default.addObserver(forName: .titleBarLaidOut, object: window, queue: nil) {
				_ in posted += 1
			}
			defer { NotificationCenter.default.removeObserver(token) }
			window.setContentSize(CGSize(width: 640, height: 360))
			window.layoutIfNeeded()
			#expect(posted > 0)
		}

		@Test func `the title bar is laid out again after AppKit lays it out on an appearance or title change`()
			async throws
		{
			let (window, layout) = window()
			defer {
				layout.detach()
				window.orderOut(nil)
			}
			window.appearance = NSAppearance(named: .aqua)
			window.title = "another title"
			window.displayIfNeeded()
			try await until("laid out again") { try laidOut(window) }
			window.title = "a third title"
			window.appearance = NSAppearance(named: .darkAqua)
			window.displayIfNeeded()
			try await until("laid out again") { try laidOut(window) }
		}

		@Test func `a switcher that grows is placed again`() async throws {
			let (window, layout) = window(switcher: "dev")
			defer {
				layout.detach()
				window.orderOut(nil)
			}
			let narrow = try #require(window.titleBarView(of: .piSwitcher)).frame.width
			layout.switcher.rootView = Text(verbatim: "a much longer name")
			try await until("placed at its new size") {
				try #require(window.titleBarView(of: .piSwitcher)).frame.width > narrow
			}
			#expect(try laidOut(window))
		}

		@Test func `detached, the switcher leaves the title bar and AppKit's places come back`() async throws {
			let (window, layout) = window()
			defer { window.orderOut(nil) }
			layout.detach()
			#expect(window.titleBarView(of: .piSwitcher) == nil)
			window.title = "another title"
			window.displayIfNeeded()
			try await until("AppKit's place") {
				buttonCentres(in: window).first.map { $0.y < TitleBarLayout<Text, Text>.barHeight / 2 } ?? false
			}
		}
	}
}
