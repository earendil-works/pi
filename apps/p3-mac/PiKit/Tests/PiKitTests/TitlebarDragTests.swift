// Where the window drags (TitlebarDrag.swift), on a window of its own: it is movable at the pointer's point in the
// titlebar area only once the page answered that pointer with no control there; the pointer is given to the page while
// the area is there and taken back once it went; given again with a new number, where it is now, when asked to. With
// the window's events as the drag's monitor sees them (no real pointer): the event's point exactly as AppKit has
// it, taken back on an exit through the window's top edge, and the window movable again on a release outside the area.
import AppKit
import CoreGraphics
import Testing
@testable import PiKit

@Suite @MainActor struct TitlebarDragTests {
	let point = CGPoint(x: 300.5, y: 10.25)
	let area = CGRect(x: 80, y: 0, width: 520, height: 32)

	/// A drag on a new window, its pointer at `point`, recording what it gives the page (numbered from 1).
	private func drag(_ body: (TitlebarDrag, NSWindow, () -> [CGPoint?]) -> Void) {
		_ = NSApplication.shared
		let window = NSWindow(
			contentRect: CGRect(x: 0, y: 0, width: 600, height: 400), styleMask: [.titled, .fullSizeContentView],
			backing: .buffered, defer: false)
		var sent: [CGPoint?] = []
		let drag = TitlebarDrag(window: window) { point in
			sent.append(point)
			return sent.count
		}
		defer { drag.stop() }
		drag.pointerNow = { [point] in point }
		body(drag, window, { sent })
	}

	@Test func theWindowIsMovableAtThePointerOnlyOnceThePageAnsweredItWithNoControl() {
		drag { drag, window, _ in
			drag.area = area
			#expect(!window.isMovable, "not answered yet")
			drag.take(PointerAnswer(ask: 1, control: CGRect(x: 290, y: 4, width: 40, height: 24)))
			#expect(!window.isMovable, "a control")
			drag.take(PointerAnswer(ask: 1, control: nil))
			#expect(window.isMovable)
			drag.area = .zero
			#expect(window.isMovable, "outside the area (the page covered): the window drags as any")
		}
	}

	@Test func theAreaComingAndGoingGivesThePointerAndTakesItBack() {
		// Astra, review round 4: an area gone (the page covered) leaves the page nothing to look at.
		drag { drag, _, sent in
			drag.area = area
			drag.area = .zero
			#expect(sent() == [point, nil])
		}
	}

	@Test func givenAgainThePointerGoesWhereItIsNowWithANewNumber() {
		drag { drag, window, sent in
			drag.area = area
			drag.take(PointerAnswer(ask: 1, control: nil))
			drag.giveAgain()
			#expect(!window.isMovable, "the page has not answered this pointer")
			#expect(sent() == [point, point])
		}
	}

	/// A window that is key.
	private final class KeyWindow: NSWindow {
		override var isKeyWindow: Bool { true }
	}

	/// A drag on a key window 600 by 400 points, its pointer where `now` says, recording what it gives the page.
	private func keyDrag(_ body: (TitlebarDrag, NSWindow, () -> [CGPoint?]) throws -> Void, now: @escaping () -> CGPoint?) rethrows {
		_ = NSApplication.shared
		let window = KeyWindow(
			contentRect: CGRect(x: 0, y: 0, width: 600, height: 400), styleMask: .borderless, backing: .buffered, defer: false)
		var sent: [CGPoint?] = []
		let drag = TitlebarDrag(window: window) { point in
			sent.append(point)
			return sent.count
		}
		defer { drag.stop() }
		drag.pointerNow = now
		try body(drag, window, { sent })
	}

	/// A mouse event of `type` at `location` in `window`'s coordinates (its bottom-left corner), as `drag`'s monitor
	/// sees it.
	private func send(_ type: NSEvent.EventType, at location: CGPoint, to window: NSWindow, through drag: TitlebarDrag) throws {
		let event = try #require(
			type == .mouseExited
				? NSEvent.enterExitEvent(
					with: type, location: location, modifierFlags: [], timestamp: 1, windowNumber: window.windowNumber,
					context: nil, eventNumber: 1, trackingNumber: 1, userData: nil)
				: NSEvent.mouseEvent(
					with: type, location: location, modifierFlags: [], timestamp: 1, windowNumber: window.windowNumber,
					context: nil, eventNumber: 1, clickCount: 1, pressure: 0))
		_ = drag.handle(event)
	}

	@Test func anExitThroughTheTopEdgeTakesThePointerBackAndTheEventsPointIsTakenExactly() throws {
		// Astra, review round 6: onto the desktop no move of the window follows; a point rounded once went unnoticed.
		var now: CGPoint?
		try keyDrag({ drag, window, sent in
			drag.area = area
			now = point
			try send(.mouseMoved, at: CGPoint(x: point.x, y: 400 - point.y), to: window, through: drag)
			#expect(sent() == [point])
			// The exit's point still on the window's edge, in the area; the pointer is gone.
			now = nil
			try send(.mouseExited, at: CGPoint(x: point.x, y: 399.75), to: window, through: drag)
			#expect(sent() == [point, nil])
			#expect(window.contentView?.trackingAreas.contains { $0.options.contains(.mouseEnteredAndExited) } == true)
		}, now: { now })
	}

	@Test func aReleaseOutsideTheAreaLeavesTheWindowMovable() throws {
		// Astra, review round 6: no answer comes for `nil`, which would make it movable again.
		var now: CGPoint? = point
		try keyDrag({ drag, window, sent in
			drag.area = area
			drag.take(PointerAnswer(ask: 1, control: CGRect(x: 290, y: 4, width: 40, height: 20)))
			#expect(!window.isMovable)
			now = CGPoint(x: 300, y: 150)
			try send(.rightMouseDragged, at: CGPoint(x: 300, y: 250), to: window, through: drag)
			try send(.rightMouseUp, at: CGPoint(x: 300, y: 250), to: window, through: drag)
			#expect(sent() == [point, nil])
			#expect(window.isMovable)
		}, now: { now })
	}
}
