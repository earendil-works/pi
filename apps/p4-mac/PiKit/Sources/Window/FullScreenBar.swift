// How the bar with the window buttons behaves over a full-screen window, switched live from Debug › Full-Screen Bar and
// kept as a user default (owner, 2026-11-27, ERNDL-1084: a deliberate exception to the rule against test modes,
// README's "How the tests are written", to compare both on real pages). Windowed, both are the same: the title bar is
// part of the page's window, see-through, and its empty parts pass clicks to the page. In full screen AppKit moves the
// bar into a window of its own above the page, which stays (its window buttons shown while the menu bar is) and takes
// every click in its row (measured):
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
 dependency (ERNDL-1084). A macOS that renames it leaves the bar opaque in the transparent mode, nothing worse. AppKit
 shows it again each time the bar comes on screen, maybe as a new view (measured in the spike), so the bar window's
 small tree is walked on every update while in full screen.
 */
@MainActor
final class FullScreenBackground {
	/// The views hidden, shown again when the mode changes to opaque.
	private var hidden: [WeakView] = []

	/// Hides the backgrounds of the full-screen bar's window `bar` for `mode`, or shows the ones hidden again.
	func follow(_ mode: FullScreenBar, bar: NSWindow) {
		switch mode {
		case .opaque:
			// Nothing is looked up for the opaque mode: only views hidden before are shown again.
			for view in hidden { view.view?.isHidden = false }
			hidden = []
		case .transparent:
			guard let backgroundClass = Self.backgroundClass else { return }
			hidden.removeAll { $0.view == nil }
			hide(backgroundClass, in: bar.contentView?.superview ?? bar.contentView)
		}
	}

	/// AppKit's class of the background, if this macOS has it: looked up once, not per view and frame.
	private static let backgroundClass: AnyClass? = NSClassFromString("NSTitlebarBackgroundView")

	/// Hides every shown view of `backgroundClass` in `view`'s tree: one AppKit replaced may still be there.
	private func hide(_ backgroundClass: AnyClass, in view: NSView?) {
		guard let view else { return }
		if type(of: view) == backgroundClass {
			if !view.isHidden {
				view.isHidden = true
				// AppKit shows the same view again on every reveal: it is kept once.
				if !hidden.contains(where: { $0.view === view }) { hidden.append(WeakView(view: view)) }
			}
			return
		}
		for sub in view.subviews { hide(backgroundClass, in: sub) }
	}

	private struct WeakView {
		weak var view: NSView?
	}
}
