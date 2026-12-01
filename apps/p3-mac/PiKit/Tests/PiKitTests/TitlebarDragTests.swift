// Where the window drags (TitlebarDrag.swift): in the titlebar area, only at the point the page's latest answer is for
// and only with no control there; a point the page has not answered for counts as a control; nowhere outside the area.
// The page is asked about whole points.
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
