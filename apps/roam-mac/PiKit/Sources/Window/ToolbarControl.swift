// The app's controls in the window's toolbar that the page keeps clear of (ChromeTracker.swift), each the page's region
// by its id (SafeAreas.swift), in the bar's order from its leading edge: Back and Forward and Home (PageHistory.swift),
// then the Pi switcher (PiSwitcher.swift); at its trailing edge, the Downloads button (DownloadsList.swift), while
// the app has downloads. AppKit lays the toolbar out, so the app reads the frame of the toolbar item that holds a
// control, found by a marker view on it, through public API only (`NSToolbarItem.view`; an item named by
// `ToolbarItem(id:)` would need a toolbar the person can customize). A marker sits on the control, not inside a menu's
// label: SwiftUI draws a menu's label as the button's title and image, and puts no view of it in the window.

import AppKit
import SwiftUI

/// An app control in the window's toolbar that the page keeps clear of.
enum ToolbarControl: String, CaseIterable {
	/// Back and Forward.
	case backForward = "back-forward"
	/// Home.
	case home
	/// The Pi switcher, named as Radius's shell names its own.
	case piSwitcher = "pi-switcher"
	/// The Downloads button, at the bar's trailing edge.
	case downloads

	/// Whether it sits at the bar's trailing edge, the titlebar area ending before it.
	var isTrailing: Bool { self == .downloads }

	/// The identifier of its marker view.
	fileprivate var identifier: NSUserInterfaceItemIdentifier { NSUserInterfaceItemIdentifier(rawValue) }
}

extension View {
	/// Marks this view as `control`, for `NSWindow.toolbarItemView(holding:)` to find its toolbar item by.
	func toolbarControl(_ control: ToolbarControl) -> some View {
		background(ToolbarControlMarker(control: control))
	}
}

/// A view that marks a toolbar control.
private struct ToolbarControlMarker: NSViewRepresentable {
	let control: ToolbarControl

	func makeNSView(context: Context) -> NSView {
		let view = MarkerView()
		view.identifier = control.identifier
		return view
	}

	func updateNSView(_ view: NSView, context: Context) {}

	/// Takes no clicks: they are the control's.
	private final class MarkerView: NSView {
		override func hitTest(_ point: NSPoint) -> NSView? { nil }
	}
}

extension NSWindow {
	/// The view of the window's toolbar item that holds `control`, as the bar draws it (the item's whole rectangle), if
	/// the window has one.
	///
	/// The toolbar's, so also while the bar lives in a window of its own over a full-screen window. A walk of the
	/// toolbar's items and their views.
	func toolbarItemView(holding control: ToolbarControl) -> NSView? {
		toolbar?.items.lazy.compactMap(\.view).first { $0.holds(control.identifier) }
	}
}

extension NSView {
	/// Whether the view or one under it has `identifier`.
	fileprivate func holds(_ identifier: NSUserInterfaceItemIdentifier) -> Bool {
		self.identifier == identifier || subviews.contains { $0.holds(identifier) }
	}
}
