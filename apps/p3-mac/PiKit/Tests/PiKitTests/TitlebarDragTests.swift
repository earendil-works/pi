// Where the window drags (TitlebarDrag.swift): in the titlebar area, only at the point the page's latest answer is for
// and only with no control there; a point the page has not answered for counts as a control; nowhere outside the area.
// The page is asked about whole points; a point the pointer comes back to is the page's until it answers again; the
// pointer is given to the page while the area is there, and taken back once it went.
import AppKit
import CoreGraphics
import Testing
@testable import PiKit

@Suite struct TitlebarDragTests {
	let area = CGRect(x: 77, y: 0, width: 1023, height: 32)
	let point = CGPoint(x: 600, y: 16)

	@Test func dragsFromAPointThePageAnsweredWithNoControl() {
		#expect(TitlebarDrag.drags(at: point, area: area, answer: PointerAnswer(at: point, control: nil)))
	}

	@Test func leavesAControlAndAPointNotAnsweredYetToThePage() {
		let menu = CGRect(x: 590, y: 4, width: 58, height: 24)
		#expect(!TitlebarDrag.drags(at: point, area: area, answer: PointerAnswer(at: point, control: menu)))
		#expect(!TitlebarDrag.drags(at: point, area: area, answer: nil))
		#expect(!TitlebarDrag.drags(at: point, area: area, answer: PointerAnswer(at: CGPoint(x: 601, y: 16), control: nil)))
	}

	@Test func leavesEverythingOutsideTheAreaToThePage() {
		let below = CGPoint(x: 600, y: 40)
		#expect(!TitlebarDrag.drags(at: below, area: area, answer: PointerAnswer(at: below, control: nil)))
		#expect(!TitlebarDrag.drags(at: point, area: .zero, answer: PointerAnswer(at: point, control: nil)))
	}

	@Test func asksAboutWholePoints() {
		#expect(TitlebarDrag.whole(CGPoint(x: 600.75, y: 16.25)) == CGPoint(x: 600, y: 16))
	}
}

/// What the drag gives the page and keeps of its answers, on a window of its own.
@Suite @MainActor struct TitlebarDragPointerTests {
	let point = CGPoint(x: 300, y: 10)

	/// A drag on a new window, its pointer at `point`, recording what it gives the page.
	private func drag(_ body: (TitlebarDrag, () -> [CGPoint?]) -> Void) {
		_ = NSApplication.shared
		let window = NSWindow(
			contentRect: CGRect(x: 0, y: 0, width: 600, height: 400), styleMask: [.titled, .fullSizeContentView],
			backing: .buffered, defer: false)
		let drag = TitlebarDrag(window: window)
		defer { drag.stop() }
		var given: [CGPoint?] = []
		drag.onPointer = { given.append($0) }
		drag.pointerNow = { [point] in point }
		body(drag, { given })
	}

	@Test func aPointTheyComeBackToIsThePagesUntilItAnswersAgain() {
		// Opus and Astra, review round 4: a button may have come there meanwhile.
		drag { drag, given in
			drag.give(point)
			drag.answer = PointerAnswer(at: point, control: nil)
			drag.give(nil)
			drag.give(point)
			#expect(drag.answer == nil)
			#expect(given() == [point, nil, point])
		}
	}

	@Test func theAreaComingAndGoingGivesThePointerAndTakesItBack() {
		// Astra, review round 4: an area gone (the page covered) leaves the page nothing to look at.
		drag { drag, given in
			drag.area = CGRect(x: 80, y: 0, width: 520, height: 32)
			drag.area = .zero
			#expect(given() == [point, nil])
		}
	}
}
