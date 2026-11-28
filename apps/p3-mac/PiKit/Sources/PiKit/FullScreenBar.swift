// How the bar with the window buttons behaves over a full-screen window, switched live from Debug › Full-Screen Bar
// and kept as a user default (owner, 2026-11-27, ERNDL-1084: a deliberate exception to p3's rule against dev modes, to
// compare both on real pages). Windowed, both are the same: the title bar is part of the page's window, see-through,
// and its empty parts pass clicks to the page. In full screen AppKit moves the bar into a window of its own above the
// page, shown while the menu bar is, which takes every click in its row (measured):
//
// - transparent (default): the bar stays see-through and the page keeps its top bar in the bar's row, as windowed.
//   Hiding the bar's background is the one dependency on macOS internals (`FullScreenBackground`); the clicks on the
//   page's part of the row are passed on to the page (`FullScreenClickForwarder`, public API).
// - opaque: macOS's own bar, public API only. The page gets the bar's height as its top inset and no titlebar area, so
//   it lays its top bar out below the bar.
import AppKit
import SwiftUI

/// The full-screen bar's mode.
enum FullScreenBar: String, CaseIterable, Identifiable {
	case transparent
	case opaque

	var id: Self { self }

	/// The user default it is kept in.
	static let key = "fullScreenBar"

	/// The mode chosen now.
	static var current: FullScreenBar {
		UserDefaults.standard.string(forKey: key).flatMap(FullScreenBar.init) ?? .transparent
	}

	/// Its item in the Debug menu.
	var title: String {
		switch self {
		case .transparent: String(localized: "Transparent, Page Bar in Its Row", bundle: .module)
		case .opaque: String(localized: "Opaque, Page Bar Below", bundle: .module)
		}
	}
}

/// The Debug menu: Full-Screen Bar.
public struct DebugCommands: Commands {
	@AppStorage(FullScreenBar.key) private var bar: FullScreenBar = .transparent

	public init() {}

	public var body: some Commands {
		CommandMenu(String(localized: "Debug", bundle: .module)) {
			Picker(String(localized: "Full-Screen Bar", bundle: .module), selection: $bar) {
				ForEach(FullScreenBar.allCases) { mode in
					Text(mode.title).tag(mode)
				}
			}
		}
	}
}

/**
 The background the full-screen bar's window paints over the page's top bar, hidden in the transparent mode. It paints
 one even with a transparent title bar (measured: alpha 1), and no public API turns it off, so the view is found by its
 class name, `NSTitlebarBackgroundView`, in the window that holds the window buttons: the one private-structure
 dependency (ERNDL-1084). A macOS that renames it leaves the bar opaque in the transparent mode, nothing worse.
 */
@MainActor
final class FullScreenBackground {
	/// The background view found in the bar's window: hidden in the transparent mode, shown in the opaque one.
	private weak var found: NSView?
	/// The bar window searched last: searched once, also when the view was not found (a macOS that renamed it).
	private weak var searched: NSWindow?

	/// Hides the background of the full-screen bar's window `bar` for `mode`, or shows it again.
	func follow(_ mode: FullScreenBar, bar: NSWindow) {
		switch mode {
		case .opaque:
			// Nothing is looked up for the opaque mode: only a view hidden before is shown again.
			if found?.isHidden == true { found?.isHidden = false }
		case .transparent:
			// Searched once per bar window; hidden again cheaply if AppKit showed it.
			if searched !== bar {
				searched = bar
				found = Self.background(in: bar.contentView?.superview ?? bar.contentView)
			}
			if found?.isHidden == false { found?.isHidden = true }
		}
	}

	private static func background(in view: NSView?) -> NSView? {
		guard let view else { return nil }
		if String(describing: type(of: view)) == "NSTitlebarBackgroundView" { return view }
		for sub in view.subviews { if let found = background(in: sub) { return found } }
		return nil
	}
}
