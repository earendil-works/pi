// Where the window drags (TitlebarDrag.swift): in the titlebar area, outside the page's controls and a 2 pt margin
// around each; nowhere outside the area.
import CoreGraphics
import Testing
@testable import PiKit

@Suite struct TitlebarDragTests {
	let area = CGRect(x: 77, y: 0, width: 1023, height: 32)
	let menu = CGRect(x: 1030, y: 15, width: 58, height: 17)

	@Test func dragsFromTheAreasEmptyParts() {
		#expect(TitlebarDrag.drags(at: CGPoint(x: 600, y: 16), area: area, controls: [menu]))
	}

	@Test func leavesThePagesControlsAndTheirEdgeToThePage() {
		#expect(!TitlebarDrag.drags(at: CGPoint(x: 1050, y: 20), area: area, controls: [menu]))
		#expect(!TitlebarDrag.drags(at: CGPoint(x: 1029, y: 20), area: area, controls: [menu]))
		#expect(TitlebarDrag.drags(at: CGPoint(x: 1026, y: 20), area: area, controls: [menu]))
	}

	@Test func leavesEverythingOutsideTheAreaToThePage() {
		#expect(!TitlebarDrag.drags(at: CGPoint(x: 600, y: 40), area: area, controls: []))
		#expect(!TitlebarDrag.drags(at: CGPoint(x: 40, y: 16), area: area, controls: []))
		#expect(!TitlebarDrag.drags(at: CGPoint(x: 600, y: 16), area: .zero, controls: []))
	}
}
