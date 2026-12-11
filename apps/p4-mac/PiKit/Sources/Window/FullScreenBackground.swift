import AppKit

/// The background the full-screen bar's window paints over the page's top bar, hidden in the transparent mode.
///
/// It paints one even with a transparent title bar (measured: alpha 1), and no public API turns it off, so the view is
/// found by its class name, `NSTitlebarBackgroundView`, in the window that holds the window buttons: the one
/// private-structure dependency (ERNDL-1084). A macOS that renames it leaves the bar opaque in the transparent mode,
/// nothing worse. AppKit shows it again each time the bar comes on screen, maybe as a new view (measured in the spike),
/// so the bar window's small tree is walked on every update while in full screen.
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

	/// Hides every shown view of `backgroundClass` in the tree of `view`: one AppKit replaced may still be there.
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
