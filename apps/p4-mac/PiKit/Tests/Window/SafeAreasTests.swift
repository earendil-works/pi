// The safe areas (SafeAreas.swift) and how a window's frames become them (`SafeAreas.measured`, `underOpaqueBar`): the
// JSON has the bridge's shape (`apps/p4/plugins/host-bridge/spec/schemas.ts`); windowed, the titlebar area starts after
// the window buttons and the top inset covers the bar; with no bar on screen the page has the whole top edge; under an
// opaque full-screen bar the page keeps out of its row; a bar sliding in from above the viewport gives no negative
// lengths; as the buttons fade in, the titlebar area makes room for them in step, on their side, also on the right (a
// right-to-left layout); a titlebar area of no height is quarter-rounded too.

import CoreGraphics
import Foundation
import Testing

@testable import PiKit

@Suite struct SafeAreasTests {
	@Test func theJSONHasTheBridgesShape() throws {
		var areas = SafeAreas()
		areas.insets.top = 32
		areas.titlebarArea = CGRect(x: 76, y: 0, width: 1024, height: 32)
		areas.regions = [.init(id: "window-controls", rect: CGRect(x: 9, y: 9, width: 54, height: 14))]
		let json = try #require(JSONSerialization.jsonObject(with: JSONEncoder().encode(areas)) as? [String: Any])
		// The bridge's version is the message's, not the safe areas'.
		#expect(Set(json.keys) == ["insets", "titlebarArea", "titlebarAreaInsetRight", "regions"])
		#expect(json["titlebarAreaInsetRight"] as? Double == 0)
		#expect(json["insets"] as? [String: Double] == ["top": 32, "right": 0, "bottom": 0, "left": 0])
		#expect(json["titlebarArea"] as? [String: Double] == ["x": 76, "y": 0, "width": 1024, "height": 32])
		let region = try #require((json["regions"] as? [[String: Any]])?.first)
		#expect(region["id"] as? String == "window-controls")
		#expect(region["width"] as? Double == 54)
	}

	@Test func windowedTheTitlebarAreaStartsAfterTheButtons() {
		let buttons = CGRect(x: 9, y: 9, width: 54, height: 14)
		let areas = SafeAreas.measured(
			viewport: CGSize(width: 1100, height: 720), bar: CGRect(x: 0, y: 0, width: 1100, height: 32),
			buttons: buttons, shown: 1)
		#expect(areas.insets.top == 32)
		#expect(areas.titlebarArea == CGRect(x: 71, y: 0, width: 1029, height: 32))
		#expect(areas.titlebarAreaInsetRight == 0, "the area reaches the right edge")
		#expect(areas.regions == [.init(id: "window-controls", rect: buttons)])
	}

	@Test func withNoBarThePageHasTheWholeTopEdge() {
		let areas = SafeAreas.measured(viewport: CGSize(width: 1470, height: 923), bar: nil, buttons: nil, shown: 0)
		#expect(areas.insets == .init())
		#expect(areas.titlebarArea == CGRect(x: 0, y: 0, width: 1470, height: 0))
		#expect(areas.regions.isEmpty)
	}

	@Test func underAnOpaqueBarThePageKeepsOutOfItsRow() {
		// Full screen on a display without a notch: the bar slid down under the menu bar (24 pt).
		let bar = CGRect(x: 0, y: 24, width: 1470, height: 32)
		let buttons = CGRect(x: 9, y: 33, width: 54, height: 14)
		let viewport = CGSize(width: 1470, height: 956)
		let transparent = SafeAreas.measured(viewport: viewport, bar: bar, buttons: buttons, shown: 1)
		#expect(transparent.insets.top == 56)
		#expect(transparent.titlebarArea == CGRect(x: 71, y: 24, width: 1399, height: 32))
		let opaque = transparent.underOpaqueBar(width: 1470)
		#expect(opaque.insets.top == 56)
		#expect(opaque.titlebarArea == CGRect(x: 0, y: 56, width: 1470, height: 0))
		#expect(opaque.titlebarAreaInsetRight == 0)
		#expect(opaque.regions == transparent.regions)
		// With no bar on screen there is no row to keep out of.
		let away = SafeAreas.measured(viewport: viewport, bar: nil, buttons: nil, shown: 0)
		#expect(away.underOpaqueBar(width: 1470) == away)
	}

	@Test func aBarSlidingInFromAboveGivesNoNegativeLengths() {
		let areas = SafeAreas.measured(
			viewport: CGSize(width: 1470, height: 956), bar: CGRect(x: 0, y: -20, width: 1470, height: 32),
			buttons: CGRect(x: 9, y: -11, width: 54, height: 14), shown: 1)
		#expect(areas.insets.top == 12)
		#expect(areas.titlebarArea == CGRect(x: 71, y: 0, width: 1399, height: 12))
		#expect(areas.regions == [.init(id: "window-controls", rect: CGRect(x: 9, y: 0, width: 54, height: 3))])
	}

	@Test func asTheButtonsFadeInTheTitlebarAreaMakesRoomForThemInStep() {
		// Full screen, the bar staying (owner, 2026-12-01: as Safari): macOS fades the window buttons in and out.
		let bar = CGRect(x: 0, y: 0, width: 1470, height: 52)
		let buttons = CGRect(x: 20, y: 19, width: 52, height: 14)
		let viewport = CGSize(width: 1470, height: 956)
		let leading = [0, 0.5, 1].map {
			SafeAreas.measured(viewport: viewport, bar: bar, buttons: buttons, shown: $0).titlebarArea.minX
		}
		#expect(leading == [0, 40, 80])
		let half = SafeAreas.measured(viewport: viewport, bar: bar, buttons: buttons, shown: 0.5)
		#expect(half.titlebarArea.width == 1430)
		#expect(half.regions == [.init(id: "window-controls", rect: buttons)], "where the buttons are, however shown")
	}

	@Test func windowButtonsOnTheRightLeaveTheLeftToThePage() {
		// Astra, review round 7: the frames of a 480-point AppKit window in a right-to-left layout.
		let buttons = CGRect(x: 411, y: 9, width: 60, height: 14)
		for (shown, width) in [(CGFloat(0), CGFloat(480)), (0.5, 441.5), (1, 403)] {
			// The page's top bar ends at the right inset, which stays put as the window resizes.
			let areas = SafeAreas.measured(
				viewport: CGSize(width: 480, height: 360), bar: CGRect(x: 0, y: 0, width: 480, height: 32),
				buttons: buttons,
				shown: shown)
			#expect(areas.titlebarArea == CGRect(x: 0, y: 0, width: width, height: 32), "\(shown)")
			#expect(areas.titlebarAreaInsetRight == 480 - width, "\(shown)")
		}
	}

	@Test func rectsAreQuantizedToQuarterPoints() {
		#expect(
			CGRect(x: 10.13, y: 0.6, width: 99.9, height: 36.01).quantized
				== CGRect(x: 10.25, y: 0.5, width: 100, height: 36))
	}

	@Test func fullWidthTitlebarAreasAreQuarterRoundedToo() {
		// Astra, review round 29: with no bar and under the opaque bar the width went out as measured (ERNDL-1474,
		// section 3).
		let viewport = CGSize(width: 900.2, height: 720)
		#expect(SafeAreas.measured(viewport: viewport, bar: nil, buttons: nil, shown: 0).titlebarArea.width == 900.25)
		let shown = SafeAreas.measured(
			viewport: viewport, bar: CGRect(x: 0, y: 24, width: 900.2, height: 52), buttons: nil, shown: 1)
		#expect(shown.underOpaqueBar(width: viewport.width).titlebarArea.width == 900.25)
	}
}
