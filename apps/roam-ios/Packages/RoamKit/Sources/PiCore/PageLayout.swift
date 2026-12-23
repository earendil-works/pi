import CoreGraphics

/// The room around the native buttons in a window's top bar.
///
/// The distances are those of iOS's own navigation bar (`UINavigationBar` with glass buttons, iOS 27.3).
public struct BarMetrics: Equatable, Sendable {
	/// A button's side, which is also iOS's least touch target.
	public static let side: CGFloat = 44
	/// The gap between two buttons.
	public static let gap: CGFloat = 12

	/// From the window's safe area to the buttons.
	public let above: CGFloat
	/// From the buttons to the bar's end.
	public let below: CGFloat
	/// From the window's leading safe area to the first button.
	public let leading: CGFloat

	/// The room in the bar of a phone or an iPad.
	///
	/// `isShort` means a phone on its side. iOS's own bar would take a fifth of that height, so these buttons keep less
	/// room.
	public init(isShort: Bool, isPad: Bool) {
		above = isShort ? 4 : 0
		below = isShort ? 4 : 10
		leading = isShort ? 8 : isPad ? 10 : 16
	}

	/// The bar's height under the window's safe area.
	public var height: CGFloat { above + Self.side + below }

	/// The page's own row in the bar of a window `width` wide, whose safe area starts at `top`.
	///
	/// The page centers its title and items in the row, so the row has as much room above the buttons as below. Part of
	/// it may lie beside the status bar, where the page draws nothing.
	public func row(top: CGFloat, width: CGFloat) -> CGRect {
		let end = top + height
		let start = max(0, end - Self.side - 2 * below)
		return CGRect(x: 0, y: start, width: width, height: end - start)
	}
}

/// The layout of a window, and what its page is told of it.
public struct PageLayout: Equatable {
	/// A native control over the page's top bar, named as a region of the bridge.
	public enum Control: String, CaseIterable, Sendable {
		case backForward = "back-forward"
		case home
		case piSwitcher = "pi-switcher"
	}

	let viewport: CGSize
	let safe: SafeAreas.Insets
	let keyboard: Bool
	let rightToLeft: Bool
	let bar: BarMetrics

	/// The layout of a web view of `viewport` in a window with this safe area and `bar`.
	///
	/// `keyboard` is true while the keyboard covers the window's bottom.
	public init(
		viewport: CGSize, top: CGFloat, left: CGFloat, bottom: CGFloat, right: CGFloat, keyboard: Bool,
		rightToLeft: Bool, bar: BarMetrics
	) {
		self.viewport = viewport
		safe = SafeAreas.Insets(top: top, right: right, bottom: bottom, left: left)
		self.keyboard = keyboard
		self.rightToLeft = rightToLeft
		self.bar = bar
	}

	/// What the page is told, with `controls` at the leading edge of its top bar.
	///
	/// The result is `nil` until the web view has a size and a control is placed. The areas leave out the bar, the
	/// sides that a notch takes in landscape, and the home indicator while no keyboard covers it.
	public func areas(controls: [Control: CGRect]) -> SafeAreas? {
		guard viewport.width > 0, !controls.isEmpty else { return nil }
		var areas = SafeAreas.measured(
			viewport: viewport, bar: bar.row(top: safe.top, width: viewport.width), buttons: nil, shown: 0,
			controls: Control.allCases.compactMap { control in
				controls[control].map { SafeAreas.Region(id: control.rawValue, rect: $0) }
			}, trailing: [], leading: rightToLeft ? .right : .left)
		areas.insets.left = safe.left
		areas.insets.right = safe.right
		areas.insets.bottom = keyboard ? 0 : safe.bottom
		let left = max(areas.titlebarArea.minX, safe.left)
		let right = max(areas.titlebarAreaInsetRight, safe.right)
		areas.titlebarArea.origin.x = left
		areas.titlebarArea.size.width = max(0, viewport.width - left - right)
		areas.titlebarAreaInsetRight = right
		return areas
	}
}
