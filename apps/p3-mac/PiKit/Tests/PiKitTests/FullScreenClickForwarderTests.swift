// The full-screen bar's clicks and scrolls passed on to the page (FullScreenClickForwarder.swift), in the transparent
// mode, with windows that stand in for full screen (AppKit puts the window buttons in a window of their own there) and
// events as the app's monitor sees them, no real pointer: a press of the window buttons stays theirs while they fade in
// and the page's titlebar area reaches under them; a scroll in the titlebar area reaches the page's window with its
// deltas and phases, a press of another button with its button number, its drag and its release after it.
import AppKit
import Testing
@testable import PiKit

@Suite(.serialized) @MainActor struct FullScreenClickForwarderTests {
	/// The page's window, in full screen with its window buttons in `bar`'s window; records the events it gets.
	private final class PageWindow: NSWindow {
		var barButton: NSButton?
		var received: [NSEvent] = []

		override var styleMask: NSWindow.StyleMask {
			// Only once it has its bar: AppKit sets up the window by its style mask first.
			get { barButton == nil ? super.styleMask : super.styleMask.union(.fullScreen) }
			set { super.styleMask = newValue }
		}

		override func standardWindowButton(_ type: NSWindow.ButtonType) -> NSButton? {
			barButton ?? super.standardWindowButton(type)
		}
		override func sendEvent(_ event: NSEvent) { received.append(event) }
	}

	/// The bar's window: records the events it gets.
	private final class BarWindow: NSWindow {
		var received: [NSEvent] = []
		override func sendEvent(_ event: NSEvent) { received.append(event) }
	}

	private let viewport = CGSize(width: 480, height: 360)
	/// Where the window buttons are in the page's viewport.
	private let buttons = CGRect(x: 20, y: 19, width: 52, height: 14)

	/// Both windows over the same screen rectangle, the buttons half faded in, in the transparent mode.
	private func forwarding(_ body: (PageWindow, BarWindow, FullScreenClickForwarder) throws -> Void) throws {
		_ = NSApplication.shared
		let frame = CGRect(origin: .zero, size: viewport)
		let page = PageWindow(contentRect: frame, styleMask: .borderless, backing: .buffered, defer: false)
		let bar = BarWindow(contentRect: frame, styleMask: .borderless, backing: .buffered, defer: false)
		let button = NSButton(frame: CGRect(x: 58, y: viewport.height - 33, width: 14, height: 14))
		button.alphaValue = 0.5
		try #require(bar.contentView).addSubview(button)
		page.barButton = button
		let defaults = UserDefaults.standard.volatileDomain(forName: UserDefaults.argumentDomain)
		UserDefaults.standard.setVolatileDomain(
			defaults.merging([FullScreenBar.key: FullScreenBar.transparent.rawValue]) { $1 }, forName: UserDefaults.argumentDomain)
		defer { UserDefaults.standard.setVolatileDomain(defaults, forName: UserDefaults.argumentDomain) }
		let forwarder = FullScreenClickForwarder(window: page)
		defer { forwarder.stop() }
		forwarder.areas = SafeAreas.measured(
			viewport: viewport, bar: CGRect(x: 0, y: 0, width: viewport.width, height: 52), buttons: buttons, shown: 0.5)
		try body(page, bar, forwarder)
	}

	/// `point` of the page's viewport in the windows' coordinates.
	private func local(_ point: CGPoint) -> CGPoint { CGPoint(x: point.x, y: viewport.height - point.y) }

	/// A mouse event of `type` at `point` of the page's viewport in `window`, as the forwarder's monitor sees it; what
	/// the monitor lets through goes to `window`.
	private func send(
		_ type: NSEvent.EventType, at point: CGPoint, to window: NSWindow, through forwarder: FullScreenClickForwarder,
		button: Int64 = 0
	) throws {
		let made = try #require(NSEvent.mouseEvent(
			with: type, location: local(point), modifierFlags: [], timestamp: 1, windowNumber: window.windowNumber,
			context: nil, eventNumber: 1, clickCount: 1, pressure: 1))
		let event = try #require(made.cgEvent)
		event.setIntegerValueField(.mouseEventButtonNumber, value: button)
		forwarder.handle(try #require(NSEvent(cgEvent: event))).map(window.sendEvent)
	}

	@Test func aPressOfAFadingWindowButtonStaysTheButtons() throws {
		// Astra, review round 6: halfway through the fade the titlebar area starts under the buttons.
		try forwarding { page, bar, forwarder in
			let point = CGPoint(x: 65, y: 26)
			try #require(forwarder.areas.titlebarArea.contains(point))
			try send(.leftMouseDown, at: point, to: bar, through: forwarder)
			#expect(bar.received.count == 1)
			#expect(page.received.isEmpty)
		}
	}

	@Test func aScrollAndAPressOfAnotherButtonInTheAreaReachThePageAsTheyWere() throws {
		// Opus, review round 6: the bar's window stays over the page's top bar in full screen.
		try forwarding { page, bar, forwarder in
			let point = CGPoint(x: 300.5, y: 20)
			let base = try #require(NSEvent.mouseEvent(
				with: .mouseMoved, location: local(point), modifierFlags: [.shift], timestamp: 1, windowNumber: bar.windowNumber,
				context: nil, eventNumber: 0, clickCount: 0, pressure: 0))
			let scroll = try #require(base.cgEvent)
			scroll.type = .scrollWheel
			scroll.setIntegerValueField(.scrollWheelEventIsContinuous, value: 1)
			scroll.setIntegerValueField(.scrollWheelEventPointDeltaAxis1, value: -7)
			scroll.setIntegerValueField(.scrollWheelEventScrollPhase, value: Int64(CGScrollPhase.changed.rawValue))
			forwarder.handle(try #require(NSEvent(cgEvent: scroll))).map(bar.sendEvent)
			for type in [NSEvent.EventType.otherMouseDown, .otherMouseDragged, .otherMouseUp] {
				try send(type, at: point, to: bar, through: forwarder, button: 2)
			}
			#expect(bar.received.isEmpty)
			let got = page.received
			#expect(got.map(\.type) == [.scrollWheel, .otherMouseDown, .otherMouseDragged, .otherMouseUp])
			#expect(got.allSatisfy { $0.window === page && $0.locationInWindow == local(point) })
			#expect(got.first?.scrollingDeltaY == -7)
			#expect(got.first?.hasPreciseScrollingDeltas == true)
			#expect(got.first?.phase == .changed)
			#expect(got.first?.modifierFlags.contains(.shift) == true)
			#expect(got.dropFirst().allSatisfy { $0.buttonNumber == 2 })
		}
	}
}
