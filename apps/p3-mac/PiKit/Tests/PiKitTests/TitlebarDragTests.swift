// Where the window drags (TitlebarDrag.swift), on a window of its own: it is movable at the pointer's point in the
// titlebar area only once the page answered that pointer with no control there; the pointer is given to the page while
// the area is there and taken back once it went; given again with a new number, where it is now, when asked to.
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
}
