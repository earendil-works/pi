// The safe areas (SafeAreas.swift) and how a window's frames become them (`SafeAreas.measured`, `underOpaqueBar`): the
// JSON has the bridge's shape (`apps/p4/plugins/host-bridge/spec/schemas.ts`); windowed, the titlebar area starts after
// the window buttons and the top inset covers the bar; with no bar on screen the page has the whole top edge; under an
// opaque full-screen bar the page keeps out of its row; a bar sliding in from above the viewport gives no negative
// lengths; as the buttons fade in, the titlebar area makes room for them in step, on their side, also on the right (a
// right-to-left layout); a titlebar area of no height is quarter-rounded too. With the Pi switcher: both regions, the
// titlebar area after the switcher, also while the buttons fade, under the opaque full-screen bar too, and on the left
// in a right-to-left layout, also a switcher reaching past the middle of the bar. With Back and Forward before the
// switcher: each a region in the bar's order, the titlebar area after the last, mirrored too. With Downloads at the
// trailing edge: its region last, the titlebar area ending before it (its inset from the right edge), mirrored too.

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
			buttons: buttons, shown: 1, controls: [], trailing: [], leading: .left)
		#expect(areas.insets.top == 32)
		#expect(areas.titlebarArea == CGRect(x: 71, y: 0, width: 1029, height: 32))
		#expect(areas.titlebarAreaInsetRight == 0, "the area reaches the right edge")
		#expect(areas.regions == [.init(id: "window-controls", rect: buttons)])
	}

	@Test func withNoBarThePageHasTheWholeTopEdge() {
		let areas = SafeAreas.measured(
			viewport: CGSize(width: 1470, height: 923), bar: nil, buttons: nil, shown: 0, controls: [], trailing: [],
			leading: .left)
		#expect(areas.insets == .init())
		#expect(areas.titlebarArea == CGRect(x: 0, y: 0, width: 1470, height: 0))
		#expect(areas.regions.isEmpty)
	}

	@Test func underAnOpaqueBarThePageKeepsOutOfItsRow() {
		// Full screen on a display without a notch: the bar slid down under the menu bar (24 pt).
		let bar = CGRect(x: 0, y: 24, width: 1470, height: 32)
		let buttons = CGRect(x: 9, y: 33, width: 54, height: 14)
		let viewport = CGSize(width: 1470, height: 956)
		let transparent = SafeAreas.measured(
			viewport: viewport, bar: bar, buttons: buttons, shown: 1, controls: [], trailing: [], leading: .left)
		#expect(transparent.insets.top == 56)
		#expect(transparent.titlebarArea == CGRect(x: 71, y: 24, width: 1399, height: 32))
		let opaque = transparent.underOpaqueBar(width: 1470)
		#expect(opaque.insets.top == 56)
		#expect(opaque.titlebarArea == CGRect(x: 0, y: 56, width: 1470, height: 0))
		#expect(opaque.titlebarAreaInsetRight == 0)
		#expect(opaque.regions == transparent.regions)
		// With no bar on screen there is no row to keep out of.
		let away = SafeAreas.measured(
			viewport: viewport, bar: nil, buttons: nil, shown: 0, controls: [], trailing: [], leading: .left)
		#expect(away.underOpaqueBar(width: 1470) == away)
	}

	@Test func aBarSlidingInFromAboveGivesNoNegativeLengths() {
		let areas = SafeAreas.measured(
			viewport: CGSize(width: 1470, height: 956), bar: CGRect(x: 0, y: -20, width: 1470, height: 32),
			buttons: CGRect(x: 9, y: -11, width: 54, height: 14), shown: 1, controls: [], trailing: [], leading: .left)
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
			SafeAreas.measured(
				viewport: viewport, bar: bar, buttons: buttons, shown: $0, controls: [], trailing: [], leading: .left
			)
			.titlebarArea.minX
		}
		#expect(leading == [0, 40, 80])
		let half = SafeAreas.measured(
			viewport: viewport, bar: bar, buttons: buttons, shown: 0.5, controls: [], trailing: [], leading: .left)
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
				buttons: buttons, shown: shown, controls: [], trailing: [], leading: .right)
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
		#expect(
			SafeAreas.measured(
				viewport: viewport, bar: nil, buttons: nil, shown: 0, controls: [], trailing: [], leading: .left
			)
			.titlebarArea.width == 900.25)
		let shown = SafeAreas.measured(
			viewport: viewport, bar: CGRect(x: 0, y: 24, width: 900.2, height: 52), buttons: nil, shown: 1,
			controls: [], trailing: [], leading: .left)
		#expect(shown.underOpaqueBar(width: viewport.width).titlebarArea.width == 900.25)
	}

	/// A windowed bar 52 points tall with the buttons and the switcher after them, as AppKit lays them out.
	private let tall = CGRect(x: 0, y: 0, width: 1100, height: 52)
	private let buttons = CGRect(x: 20, y: 19, width: 52, height: 14)
	private let switcher = CGRect(x: 96, y: 8, width: 81, height: 36)

	@Test func withTheSwitcherBothAreRegionsAndTheTitlebarAreaStartsAfterTheSwitcher() {
		let areas = SafeAreas.measured(
			viewport: CGSize(width: 1100, height: 720), bar: tall, buttons: buttons, shown: 1,
			controls: [.init(id: "pi-switcher", rect: switcher)],
			trailing: [], leading: .left)
		#expect(
			areas.regions == [
				.init(id: "window-controls", rect: buttons), .init(id: "pi-switcher", rect: switcher),
			])
		#expect(areas.titlebarArea == CGRect(x: 185, y: 0, width: 915, height: 52))
		#expect(areas.insets.top == 52)
	}

	@Test
	func `with Back and Forward before the switcher each is a region and the titlebar area starts after the last`() {
		let backForward = CGRect(x: 96, y: 8, width: 72, height: 36)
		let after = switcher.offsetBy(dx: 80, dy: 0)
		let areas = SafeAreas.measured(
			viewport: CGSize(width: 1100, height: 720), bar: tall, buttons: buttons, shown: 1,
			controls: [.init(id: "back-forward", rect: backForward), .init(id: "pi-switcher", rect: after)],
			trailing: [], leading: .left)
		#expect(areas.regions.map(\.id) == ["window-controls", "back-forward", "pi-switcher"])
		#expect(areas.regions[1].rect == backForward)
		#expect(areas.titlebarArea == CGRect(x: 265, y: 0, width: 835, height: 52))
		// Mirrored: the controls right of the page, from the right edge.
		let mirrored = SafeAreas.measured(
			viewport: CGSize(width: 1100, height: 720), bar: tall,
			buttons: CGRect(x: 1028, y: 19, width: 52, height: 14),
			shown: 1,
			controls: [
				.init(id: "back-forward", rect: CGRect(x: 932, y: 8, width: 72, height: 36)),
				.init(id: "pi-switcher", rect: CGRect(x: 843, y: 8, width: 81, height: 36)),
			], trailing: [], leading: .right)
		#expect(mirrored.titlebarArea == CGRect(x: 0, y: 0, width: 835, height: 52))
	}

	@Test func theSwitcherKeepsItsRoomWhileTheButtonsFade() {
		// Full screen: macOS fades the buttons; the switcher is the bar's, never faded.
		let viewport = CGSize(width: 1470, height: 956)
		let bar = CGRect(x: 0, y: 0, width: 1470, height: 52)
		for shown in [0, 0.5, 1] {
			let areas = SafeAreas.measured(
				viewport: viewport, bar: bar, buttons: buttons, shown: shown,
				controls: [.init(id: "pi-switcher", rect: switcher)], trailing: [], leading: .left)
			#expect(areas.titlebarArea.minX == 185, "\(shown)")
		}
		// Buttons drawn after the switcher would push it: the wider of the two holds.
		let late = CGRect(x: 200, y: 19, width: 52, height: 14)
		let areas = SafeAreas.measured(
			viewport: viewport, bar: bar, buttons: late, shown: 1, controls: [.init(id: "pi-switcher", rect: switcher)],
			trailing: [], leading: .left)
		#expect(areas.titlebarArea.minX == 260)
	}

	@Test func underTheOpaqueBarTheSwitchersRegionStays() {
		let bar = CGRect(x: 0, y: 24, width: 1470, height: 52)
		let viewport = CGSize(width: 1470, height: 956)
		let inBar = switcher.offsetBy(dx: 0, dy: 24)
		let opaque = SafeAreas.measured(
			viewport: viewport, bar: bar, buttons: buttons.offsetBy(dx: 0, dy: 24), shown: 1,
			controls: [.init(id: "pi-switcher", rect: inBar)],
			trailing: [], leading: .left
		).underOpaqueBar(width: 1470)
		#expect(opaque.titlebarArea == CGRect(x: 0, y: 76, width: 1470, height: 0))
		#expect(opaque.regions.map(\.id) == ["window-controls", "pi-switcher"])
		#expect(opaque.regions.last?.rect == inBar)
	}

	@Test func rightToLeftTheSwitcherLeftOfTheButtonsLeavesTheLeftToThePage() {
		// Mirrored: the buttons on the right, the switcher left of them.
		let viewport = CGSize(width: 1100, height: 720)
		let rtlButtons = CGRect(x: 1028, y: 19, width: 52, height: 14)
		let rtlSwitcher = CGRect(x: 923, y: 8, width: 81, height: 36)
		let areas = SafeAreas.measured(
			viewport: viewport, bar: tall, buttons: rtlButtons, shown: 1,
			controls: [.init(id: "pi-switcher", rect: rtlSwitcher)], trailing: [], leading: .right)
		#expect(areas.titlebarArea == CGRect(x: 0, y: 0, width: 915, height: 52))
		#expect(areas.regions.map(\.id) == ["window-controls", "pi-switcher"])
		// Buttons drawn before the switcher would push it: the wider of the two holds.
		let early = CGRect(x: 900, y: 19, width: 52, height: 14)
		let pushed = SafeAreas.measured(
			viewport: viewport, bar: tall, buttons: early, shown: 1,
			controls: [.init(id: "pi-switcher", rect: rtlSwitcher)], trailing: [], leading: .right)
		#expect(pushed.titlebarArea.width == 892)
	}

	@Test func aSwitcherReachingPastTheMiddleStillLeavesTheRestToThePage() {
		// Told by its midpoint, a wide switcher (x 96 to 396 in a 480-point window) would count as the right edge's,
		// and the titlebar area shrink to x 80 to 88.
		let viewport = CGSize(width: 480, height: 360)
		let bar = CGRect(x: 0, y: 0, width: 480, height: 52)
		let wide = CGRect(x: 96, y: 8, width: 300, height: 36)
		let areas = SafeAreas.measured(
			viewport: viewport, bar: bar, buttons: buttons, shown: 1, controls: [.init(id: "pi-switcher", rect: wide)],
			trailing: [], leading: .left)
		#expect(areas.titlebarArea == CGRect(x: 404, y: 0, width: 76, height: 52))
		// Mirrored.
		let mirrored = SafeAreas.measured(
			viewport: viewport, bar: bar, buttons: CGRect(x: 408, y: 19, width: 52, height: 14), shown: 1,
			controls: [.init(id: "pi-switcher", rect: CGRect(x: 84, y: 8, width: 300, height: 36))], trailing: [],
			leading: .right)
		#expect(mirrored.titlebarArea == CGRect(x: 0, y: 0, width: 76, height: 52))
	}

	@Test func `a trailing control is a region last, the titlebar area ending before it, mirrored too`() {
		let downloads = CGRect(x: 1040, y: 8, width: 44, height: 36)
		let areas = SafeAreas.measured(
			viewport: CGSize(width: 1100, height: 720), bar: tall, buttons: buttons, shown: 1,
			controls: [.init(id: "pi-switcher", rect: switcher)], trailing: [.init(id: "downloads", rect: downloads)],
			leading: .left)
		#expect(areas.regions.map(\.id) == ["window-controls", "pi-switcher", "downloads"])
		#expect(areas.regions.last?.rect == downloads)
		#expect(areas.titlebarArea == CGRect(x: 185, y: 0, width: 847, height: 52))
		#expect(areas.titlebarAreaInsetRight == 68)
		// Mirrored: the buttons and the switcher on the right, Downloads on the left.
		let mirrored = SafeAreas.measured(
			viewport: CGSize(width: 1100, height: 720), bar: tall,
			buttons: CGRect(x: 1028, y: 19, width: 52, height: 14), shown: 1,
			controls: [.init(id: "pi-switcher", rect: CGRect(x: 923, y: 8, width: 81, height: 36))],
			trailing: [.init(id: "downloads", rect: CGRect(x: 16, y: 8, width: 44, height: 36))], leading: .right)
		#expect(mirrored.titlebarArea == CGRect(x: 68, y: 0, width: 847, height: 52))
		#expect(mirrored.titlebarAreaInsetRight == 185)
	}
}
