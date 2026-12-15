// How the bar with the window buttons behaves over a full-screen window, switched live from Debug › Full-Screen Bar and
// kept as a user default (owner, 2026-11-27, ERNDL-1084: a deliberate exception to the rule against test modes,
// README's "How the tests are written", to compare both on real pages). Windowed, both are the same: the title bar is
// part of the page's window, see-through, and its empty parts pass clicks to the page. In full screen AppKit moves the
// bar into a window of its own above the page, shown while the menu bar is (the window has no toolbar, whose bar would
// stay), which takes every click in its row (measured):
//
// - transparent (default): the bar stays see-through and the page keeps its top bar in the bar's row, as windowed.
//   Hiding the bar's background depends on macOS internals (FullScreenBackground.swift); the clicks on the page's
//   part of the row are passed on to the page (`FullScreenClickForwarder`, public API).
// - opaque: macOS's own bar, public API only. The page gets the bar's height as its top inset and no titlebar area, so
//   it lays its top bar out below the bar.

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

	/// The Debug menu.
	public init() {}

	/// The Debug menu with its Full-Screen Bar picker.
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
