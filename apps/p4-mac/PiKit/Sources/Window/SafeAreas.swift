// The safe areas the app gives the page (the host bridge's `values`, ERNDL-1474, section 3): where its native controls
// cover the page, and how they follow from the window's frames. The shape is the bridge's (`Values` in
// `apps/p4/plugins/host-bridge/spec/schemas.ts`, without the link base, which only the Radius shell gives): Apple's
// insets, the Window Controls Overlay's titlebar area and each control's rectangle by id. CSS pixels of the page's
// viewport, which is the window's content area here (the web view fills the window, page zoom 1). The page applies
// them; the app only measures and sends them.

import CoreGraphics
import Foundation

/// Where the app's native controls cover the page.
struct SafeAreas: Equatable, Encodable {
	/// The distance from each edge that the page's full-width content and controls keep out of.
	struct Insets: Equatable, Encodable {
		/// Below the top bar (with the menu bar over a full-screen window, below both).
		var top: CGFloat = 0
		/// Nothing covers the other edges yet.
		var right: CGFloat = 0
		var bottom: CGFloat = 0
		var left: CGFloat = 0
	}

	/// One native control's rectangle: where, never what.
	struct Region: Equatable, Encodable {
		/// What the control is: `window-controls` (the window buttons).
		var id: String
		var rect: CGRect

		func encode(to encoder: any Encoder) throws {
			var container = encoder.container(keyedBy: RectKeys.self)
			try container.encode(id, forKey: .id)
			try encodeRect(rect, to: &container)
		}
	}

	var insets = Insets()
	/// The free span of the top bar beside the app's controls: the page may draw there, the window drags from what it
	/// marks for dragging and answers free.
	///
	/// No height while no bar is on screen.
	var titlebarArea: CGRect = .zero
	/// The distance from the titlebar area's right edge to the viewport's: the page keeps its top bar's end there,
	/// which stays put while the window resizes (the area's width follows the window only once the page has these).
	var titlebarAreaInsetRight: CGFloat = 0
	/// The app's controls in the viewport.
	var regions: [Region] = []

	func encode(to encoder: any Encoder) throws {
		var container = encoder.container(keyedBy: Keys.self)
		try container.encode(insets, forKey: .insets)
		var area = container.nestedContainer(keyedBy: RectKeys.self, forKey: .titlebarArea)
		try encodeRect(titlebarArea, to: &area)
		try container.encode(titlebarAreaInsetRight, forKey: .titlebarAreaInsetRight)
		try container.encode(regions, forKey: .regions)
	}

	private enum Keys: String, CodingKey { case insets, titlebarArea, titlebarAreaInsetRight, regions }

	/// The gap between the window buttons and the titlebar area the page gets.
	static let gap: CGFloat = 8

	/// The safe areas of a viewport of `viewport` whose top bar (`bar`, none while no bar is on screen) holds the
	/// window buttons (`buttons`, drawn `shown` opaque, from 0 to 1), the page keeping its top bar in the bar's row.
	///
	/// The titlebar area keeps clear of the buttons, on their side (the leading one, the right in a right-to-left
	/// layout), as far as they are shown: as macOS fades them in over a full-screen window, the page's top bar makes
	/// room for them in step, as a browser's toolbar does.
	static func measured(viewport: CGSize, bar: CGRect?, buttons: CGRect?, shown: CGFloat) -> SafeAreas {
		var areas = SafeAreas()
		guard let bar, bar.height > 0 else {
			// No bar on screen (its view hidden, faded out, or in a window that is not): the whole top edge is the
			// page's, as the Window Controls Overlay has it for a window without an overlay (full width, no height).
			areas.titlebarArea = CGRect(x: 0, y: 0, width: viewport.width, height: 0).quantized
			return areas
		}
		let bottom = max(0, bar.maxY)
		areas.insets.top = bottom.rounded(.up)
		let top = max(0, bar.minY)
		let scale = min(max(shown, 0), 1)
		var leading: CGFloat = 0
		var trailing: CGFloat = 0
		if let buttons, buttons.midX < viewport.width / 2 {
			leading = (buttons.maxX + gap) * scale
		} else if let buttons {
			// On the right (Astra, review round 7: else the page got a 1-point area right of them).
			trailing = (viewport.width - buttons.minX + gap) * scale
		}
		let width = max(0, viewport.width - leading - trailing)
		areas.titlebarArea = CGRect(x: leading, y: top, width: width, height: bottom - top).quantized
		areas.titlebarAreaInsetRight = (viewport.width - leading - width).quantized
		// Only what is inside the viewport: the bar slides in from above it, and the bridge takes no negative lengths.
		let inside = buttons?.intersection(CGRect(origin: .zero, size: viewport))
		if let inside, !inside.isNull { areas.regions = [Region(id: "window-controls", rect: inside.quantized)] }
		return areas
	}

	/// These safe areas of a viewport `width` wide under an opaque bar, which takes its row's clicks: the page keeps
	/// out of the row, its titlebar area the bar's bottom edge, full width, with no height.
	func underOpaqueBar(width: CGFloat) -> SafeAreas {
		guard titlebarArea.height > 0 else { return self }
		var areas = self
		areas.titlebarArea = CGRect(x: 0, y: titlebarArea.maxY, width: width, height: 0).quantized
		areas.titlebarAreaInsetRight = 0
		return areas
	}
}

/// A rectangle's keys in the bridge, and a region's id beside them.
private enum RectKeys: String, CodingKey { case id, x, y, width, height }

/// `rect` as the bridge's `x`, `y`, `width` and `height`.
private func encodeRect(_ rect: CGRect, to container: inout KeyedEncodingContainer<RectKeys>) throws {
	try container.encode(rect.minX, forKey: .x)
	try container.encode(rect.minY, forKey: .y)
	try container.encode(rect.width, forKey: .width)
	try container.encode(rect.height, forKey: .height)
}

extension CGRect {
	/// Rounded to quarter points: stable across frames of an animation, precise enough for layout.
	var quantized: CGRect {
		CGRect(x: minX.quantized, y: minY.quantized, width: width.quantized, height: height.quantized)
	}
}

extension CGFloat {
	/// Rounded to quarter points, as `CGRect.quantized`.
	var quantized: CGFloat { (self * 4).rounded() / 4 }
}
