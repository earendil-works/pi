// The window's title bar without a toolbar: the window buttons centred in a bar as tall as the page's top bar, and the
// app's controls after them: Back and Forward, then the Pi switcher (TitleBarControl.swift).
//
// macOS 26 rounds a window's corners concentric with its bar's controls: a window with a toolbar gets a corner of
// about 32 points, one without a toolbar about 17. The window has none, for the smaller corner, so its title bar alone
// is AppKit's 32 points, its buttons centred 16 points from the top: above the middle of the page's 52-point top bar.
// So the title bar's container is made 52 points tall, pinned to the window's top, and the buttons centred in it, as
// far from the leading edge as from the top (as macOS centres them in a toolbar's bar), keeping AppKit's spacing; AppKit
// draws them and tracks their hover where they are put. Each control, which a toolbar item held before, is a hosting
// view in the container, beside the title bar view: in the title bar, where AppKit gives it its clicks (a view over the
// page there gets none, TitlebarDrag.swift), centred in the bar after the buttons, one after the other.
//
// AppKit lays the title bar out again whenever it sees fit: a resize, leaving full screen, an appearance or a title
// change (measured: back at 32 points, the buttons 16 from the top). Each time it moves the container, the title bar
// view or a button, which posts the view's frame change, so the layout runs again, but in a layout pass, from a view of
// its own in the title bar view: run from the frame change itself, inside AppKit's layout, AppKit took a frame set
// there back at once (measured: the zoom button, after a title change). The layout pass runs after AppKit's own and
// before the window draws, so no frame shows AppKit's places. A control whose size changes (the switcher's Pi's name)
// asks for a layout pass too. Each layout posts `titleBarLaidOut`, and ChromeTracker measures the window again.
//
// In full screen the title bar is in the bar's own window, which AppKit lays out: only the controls are placed there,
// after AppKit's buttons. The container is the buttons' view's parent, a structure AppKit does not document: a macOS
// that changes it leaves the buttons where AppKit puts them and the controls out of the window, and the page follows
// what is on screen (ChromeTracker measures the frames AppKit ends with).

import AppKit
import SwiftUI

/// Lays out the title bar of a window: its buttons centred in a bar `TitleBarLayout.barHeight` tall at its top while
/// windowed, then `BackForward` and `Switcher` after them, until `detach`.
@MainActor
final class TitleBarLayout<BackForward: View, Switcher: View> {
	/// Back and Forward's view in the title bar.
	let backForward: ControlHost<BackForward>
	/// The switcher's view in the title bar.
	let switcher: ControlHost<Switcher>
	private let pass = LayoutPass()
	private lazy var observers = Observers(self)
	private weak var window: NSWindow?
	/// The views whose frame changes are followed: the title bar's container, its view and the buttons, as last found.
	private var followed: [NSView] = []
	/// Laying out now: the frames it sets post changes of their own.
	private var laying = false

	/// A layout showing `backForward` as Back and Forward and `switcher` as the switcher.
	init(backForward: BackForward, switcher: Switcher) {
		self.backForward = ControlHost(rootView: backForward)
		self.switcher = ControlHost(rootView: switcher)
		self.backForward.identifier = TitleBarControl.backForward.identifier
		self.switcher.identifier = TitleBarControl.piSwitcher.identifier
		for control in controls {
			control.onResize = { [weak self] in self?.needsLayout() }
		}
		pass.onLayout = { [weak self] in self?.layout() }
	}

	/// The controls' views in the bar's order.
	private var controls: [any ResizingView] { [backForward, switcher] }

	/// Lays out the title bar of `window` now and each time AppKit moves its parts, until `detach`.
	func attach(_ window: NSWindow) {
		guard window !== self.window else { return }
		detach()
		self.window = window
		layout()
	}

	/// Takes the controls out of the title bar and stops laying it out: the window closed or the view went.
	func detach() {
		observers.removeAll()
		followed = []
		for control in controls {
			control.removeFromSuperview()
		}
		pass.removeFromSuperview()
		window = nil
	}

	/// The height of the bar the window buttons and the controls are centred in: the page's top bar's (p4's
	/// `--titlebar-area-height`, Elanor's top navigation).
	static var barHeight: CGFloat { 52 }

	/// The gap between the window buttons and the first control.
	static var buttonsGap: CGFloat { 12 }

	/// The gap between two controls.
	static var controlsGap: CGFloat { 8 }

	/// Asks for a layout in the next layout pass.
	private func needsLayout() {
		if !laying { pass.needsLayout = true }
	}

	/// Places the container, the buttons and the controls, from what AppKit laid out; again while AppKit moves them as
	/// they are set, up to three times.
	private func layout() {
		guard !laying, let window else { return }
		laying = true
		defer { laying = false }
		for _ in 0..<3 {
			guard let moved = place(in: window), moved else { break }
		}
		NotificationCenter.default.post(name: .titleBarLaidOut, object: window)
	}

	/// Places the parts of the title bar of `window` once; whether a frame changed.
	///
	/// Nil when the title bar is not as AppKit had it (no buttons, or not in one title bar view in a container).
	private func place(in window: NSWindow) -> Bool? {
		let buttons = window.windowButtons
		guard let first = buttons.first, let last = buttons.last, let bar = first.superview,
			let container = bar.superview, let frameView = container.superview,
			buttons.allSatisfy({ $0.superview === bar })
		else { return nil }
		if pass.superview !== bar { bar.addSubview(pass) }
		for control in controls where control.superview !== container {
			container.addSubview(control)
		}
		follow([container, bar] + buttons)
		var moved = false
		let rightToLeft = window.windowTitlebarLayoutDirection == .rightToLeft
		if !window.styleMask.contains(.fullScreen) {
			let height = Self.barHeight
			var frame = container.frame
			frame.size.height = height
			frame.origin.y = frameView.isFlipped ? 0 : frameView.bounds.height - height
			// The title bar view inside follows its container's height (its autoresizing).
			moved = set(container, frame) || moved
			// AppKit's spacing, as it laid them out (kept by every layout since), on either side.
			let spacing = buttons.count > 1 ? abs(buttons[1].frame.midX - first.frame.midX) - first.frame.width : 0
			var offset = height / 2 - first.frame.width / 2
			for button in buttons {
				let x = rightToLeft ? bar.bounds.width - offset - button.frame.width : offset
				let y = ((bar.bounds.height - button.frame.height) / 2).rounded()
				moved = set(button, CGRect(origin: CGPoint(x: x, y: y), size: button.frame.size)) || moved
				offset += button.frame.width + spacing
			}
		}
		let end = container.convert(last.frame, from: bar)
		// Where the next control starts, from the buttons' end.
		var edge = rightToLeft ? end.minX - Self.buttonsGap : end.maxX + Self.buttonsGap
		for control in controls {
			let size = control.fittingSize
			let x = rightToLeft ? edge - size.width : edge
			let y = ((container.bounds.height - size.height) / 2).rounded()
			moved = set(control, CGRect(origin: CGPoint(x: x, y: y), size: size)) || moved
			edge = rightToLeft ? x - Self.controlsGap : x + size.width + Self.controlsGap
		}
		return moved
	}

	/// Sets the frame of `view` to `frame` unless it has it; whether it set it.
	private func set(_ view: NSView, _ frame: CGRect) -> Bool {
		guard view.frame != frame else { return false }
		view.frame = frame
		return true
	}

	/// Follows the frame changes of `views`, unless they are the ones followed already (AppKit may replace them).
	private func follow(_ views: [NSView]) {
		guard views.count != followed.count || zip(views, followed).contains(where: { $0 !== $1 }) else { return }
		observers.removeAll()
		followed = views
		for view in views {
			observers.observe(NSView.frameDidChangeNotification, object: view) { $0.needsLayout() }
		}
	}
}

extension Notification.Name {
	/// Posted, with the window as its object, each time a window's title bar was laid out (`TitleBarLayout`).
	static let titleBarLaidOut = Notification.Name("PiTitleBarLaidOut")
}

/// A view that says when its size may have changed.
@MainActor
protocol ResizingView: NSView {
	/// Called when the view's size may have changed.
	var onResize: (() -> Void)? { get set }
}

/// A control's hosting view: it says when its size changes, for the layout to place it again.
final class ControlHost<Content: View>: NSHostingView<Content>, ResizingView {
	/// Called when the control's size may have changed (its content changed).
	var onResize: (() -> Void)?

	override func invalidateIntrinsicContentSize() {
		super.invalidateIntrinsicContentSize()
		onResize?()
	}
}

/// A view of no size in the title bar view, whose layout runs in the window's layout pass after AppKit's.
private final class LayoutPass: NSView {
	var onLayout: (() -> Void)?

	override func layout() {
		super.layout()
		onLayout?()
	}

	/// Takes no clicks: they are the title bar's.
	override func hitTest(_ point: NSPoint) -> NSView? { nil }
}
