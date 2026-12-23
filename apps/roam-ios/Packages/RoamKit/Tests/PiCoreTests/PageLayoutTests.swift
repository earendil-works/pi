import CoreGraphics
import Testing

@testable import PiCore

@Suite struct PageLayoutTests {
	private let back = CGRect(x: 16, y: 62, width: 44, height: 44)
	private let pi = CGRect(x: 72, y: 62, width: 44, height: 44)

	private func areas(
		_ size: CGSize, _ safe: (CGFloat, CGFloat, CGFloat, CGFloat), keyboard: Bool = false, rightToLeft: Bool = false,
		isShort: Bool = false, controls: [PageLayout.Control: CGRect]
	) throws -> SafeAreas {
		let layout = PageLayout(
			viewport: size, top: safe.0, left: safe.1, bottom: safe.2, right: safe.3, keyboard: keyboard,
			rightToLeft: rightToLeft, bar: BarMetrics(isShort: isShort, isPad: false))
		return try #require(layout.areas(controls: controls))
	}

	@Test func `in portrait the page has the bar's row after the controls, and keeps off the home indicator`() throws {
		let told = try areas(
			CGSize(width: 402, height: 874), (62, 0, 34, 0),
			controls: [.backForward: back, .piSwitcher: pi])
		#expect(told.titlebarArea == CGRect(x: 124, y: 52, width: 278, height: 64))
		#expect(told.titlebarAreaInsetRight == 0)
		#expect(told.insets == SafeAreas.Insets(top: 116, right: 0, bottom: 34, left: 0))
		#expect(told.regions.map(\.id) == ["back-forward", "pi-switcher"])
	}

	@Test func `with the keyboard up nothing covers the page's bottom`() throws {
		let told = try areas(
			CGSize(width: 402, height: 490), (62, 0, 34, 0), keyboard: true,
			controls: [.backForward: back])
		#expect(told.insets.bottom == 0)
	}

	@Test func `in landscape both ends of the bar keep off the notch's sides`() throws {
		let told = try areas(
			CGSize(width: 874, height: 402), (0, 62, 20, 62), isShort: true,
			controls: [.backForward: CGRect(x: 70, y: 4, width: 44, height: 44)])
		#expect(told.titlebarArea == CGRect(x: 122, y: 0, width: 690, height: 52))
		#expect(told.titlebarAreaInsetRight == 62)
		#expect(told.insets == SafeAreas.Insets(top: 52, right: 62, bottom: 20, left: 62))
	}

	@Test func `right to left, the controls take the right end`() throws {
		let told = try areas(
			CGSize(width: 402, height: 874), (62, 0, 34, 0), rightToLeft: true,
			controls: [.backForward: CGRect(x: 342, y: 62, width: 44, height: 44)])
		#expect(told.titlebarArea == CGRect(x: 0, y: 52, width: 334, height: 64))
		#expect(told.titlebarAreaInsetRight == 68)
	}

	@Test func `the page's row is centred on the buttons, and never starts off the screen`() {
		let bar = BarMetrics(isShort: false, isPad: false)
		#expect(bar.row(top: 62, width: 402).midY == back.midY)
		// A phone with a home button has a status bar 20 points high.
		#expect(bar.row(top: 20, width: 375) == CGRect(x: 0, y: 10, width: 375, height: 64))
		#expect(BarMetrics(isShort: true, isPad: false).row(top: 0, width: 667).midY == 26)
	}

	@Test func `nothing is told before the web view has a size and a control is placed`() {
		let bar = BarMetrics(isShort: false, isPad: false)
		let none = PageLayout(
			viewport: .zero, top: 62, left: 0, bottom: 34, right: 0, keyboard: false, rightToLeft: false, bar: bar)
		#expect(none.areas(controls: [.backForward: back]) == nil)
		let sized = PageLayout(
			viewport: CGSize(width: 402, height: 874), top: 62, left: 0, bottom: 34, right: 0, keyboard: false,
			rightToLeft: false, bar: bar)
		#expect(sized.areas(controls: [:]) == nil)
	}
}
