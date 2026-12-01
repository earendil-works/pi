// Measures what the window's native controls cover and turns it into the page's safe areas (SafeAreas.swift).
//
// The controls are the system's own: the window buttons in the title bar, which the page fills (a full-size content
// view with a transparent title bar). The system lays them out and animates them (full screen, the menu bar sliding in
// over a full-screen window, the window buttons fading in and out there), so the tracker never computes positions: it
// reads the frames AppKit ended up with, in screen coordinates, because in full screen the title bar lives in a window
// of its own that moves down with the menu bar, and how opaque the buttons are drawn this frame, so the page's top bar
// makes room for them as they fade in and takes it back as they fade out (`SafeAreas.measured`).
//
// Timing: a resize (also of the content's layout) and full-screen transitions arrive as notifications, the Debug
// menu's mode as a defaults change. Nothing announces the menu bar sliding in over a full-screen window, nor the end of
// a fade, so while in full screen (or on the way), and while the window buttons fade, a display link reads the frames
// on every frame and the page follows the system's own animation. A change is reported once.
import AppKit
import QuartzCore

@MainActor
final class ChromeTracker: NSObject {
	private weak var window: NSWindow?
	private lazy var observers = Observers(self)
	private var layoutObservation: NSKeyValueObservation?
	private var displayLink: CADisplayLink?
	private var transitioning = false
	private let background = FullScreenBackground()
	/// The safe areas reported last.
	private(set) var current: SafeAreas?

	/// Gets every change of the safe areas, once per change.
	var onChange: ((SafeAreas) -> Void)?

	/// Follows `window` until `detach`.
	func attach(_ window: NSWindow) {
		self.window = window
		observers.observe(NSWindow.didResizeNotification, object: window) { $0.update() }
		for name in [NSWindow.willEnterFullScreenNotification, NSWindow.willExitFullScreenNotification] {
			observers.observe(name, object: window) { $0.transition(started: true) }
		}
		for name in [NSWindow.didEnterFullScreenNotification, NSWindow.didExitFullScreenNotification] {
			observers.observe(name, object: window) { $0.transition(started: false) }
		}
		// The Debug menu's full-screen bar.
		observers.observe(UserDefaults.didChangeNotification, object: nil) { $0.update() }
		// The title bar's height changes without a resize (a toolbar added, full screen).
		layoutObservation = window.observe(\.contentLayoutRect) { [weak self] _, _ in
			MainActor.assumeIsolated { self?.update() }
		}
		update()
	}

	/// Stops following: the window closed. What it measured and a full-screen transition it was in are its own: the
	/// next window starts with neither, and its first measurement is a change, also at the same size.
	func detach() {
		observers.removeAll()
		layoutObservation = nil
		transitioning = false
		followFrames(false)
		window = nil
		current = nil
	}

	private func transition(started: Bool) {
		transitioning = started
		update()
	}

	@objc private func tick(_ link: CADisplayLink) { update() }

	/// Runs the display link while `needed` (in full screen, on the way there or back, or while the buttons fade).
	private func followFrames(_ needed: Bool) {
		if needed, displayLink == nil, let view = window?.contentView {
			let link = view.displayLink(target: self, selector: #selector(tick))
			link.add(to: .main, forMode: .common)
			displayLink = link
		} else if !needed {
			// The display link keeps its target until it is invalidated.
			displayLink?.invalidate()
			displayLink = nil
		}
	}

	/// Measures the window and reports the safe areas when they changed.
	func update() {
		guard let window, let content = window.contentView else { return }
		let fullScreen = window.styleMask.contains(.fullScreen)
		let mode = FullScreenBar.current
		// In full screen the window buttons live in the bar's own window.
		if fullScreen, let bar = window.standardWindowButton(.closeButton)?.window, bar !== window {
			background.follow(mode, bar: bar)
		}
		let buttonViews = [NSWindow.ButtonType.closeButton, .miniaturizeButton, .zoomButton].compactMap { window.standardWindowButton($0) }
		let buttons = buttonViews.compactMap { local($0, in: window, content: content) }.reduce(CGRect.null) { $0.union($1) }
		// The bar the buttons sit in: their container, the title bar view.
		let bar = local(buttonViews.first?.superview, in: window, content: content)
		let shown = buttonViews.first.map(opacity(of:)) ?? 0
		// A fade under way is followed to its end, also after the last event, which may come mid-fade (opus, review
		// round 6).
		followFrames(transitioning || fullScreen || buttonViews.first.map(fading) == true)
		let measured = SafeAreas.measured(
			viewport: content.bounds.size, bar: bar, buttons: buttons.isNull ? nil : buttons, shown: shown)
		let areas = fullScreen && mode == .opaque ? measured.underOpaqueBar(width: content.bounds.width) : measured
		guard areas != current else { return }
		current = areas
		onChange?(areas)
	}

	/// `view`'s frame in the content view's top-left coordinates, while it is shown (more than 1% opaque on screen) and
	/// inside the window. A view of the window itself counts also before the window is on screen (attached before it is
	/// ordered in, which sends no resize); one in the full-screen bar's own window only while that window is (the bar
	/// is away otherwise).
	private func local(_ view: NSView?, in window: NSWindow, content: NSView) -> CGRect? {
		guard let view, let host = view.window, host === window || host.isVisible, !view.isHiddenOrHasHiddenAncestor,
			opacity(of: view) > 0.01
		else { return nil }
		let screen = host.convertToScreen(view.convert(view.bounds, to: nil))
		var rect = content.convert(window.convertFromScreen(screen), from: nil)
		let size = content.bounds.size
		if !content.isFlipped { rect.origin.y = size.height - rect.maxY }
		let visible = rect.intersection(CGRect(origin: .zero, size: size))
		return visible.width >= 1 && visible.height >= 1 ? rect : nil
	}

	/// How opaque `view` is on screen now: its window's alpha and every ancestor's opacity as drawn this frame (macOS
	/// fades the full-screen bar and its window buttons in and out; a view's `alphaValue` is the fade's end at once,
	/// its layer's presentation the value on screen).
	private func opacity(of view: NSView) -> CGFloat {
		var opacity = view.window?.alphaValue ?? 1
		var node: NSView? = view
		while let current = node {
			opacity *= current.layer?.presentation().map { CGFloat($0.opacity) } ?? current.alphaValue
			node = current.superview
		}
		return opacity
	}

	/// Whether `view` or an ancestor fades now: its layer is drawn at another opacity than the one it ends with.
	private func fading(_ view: NSView) -> Bool {
		var node: NSView? = view
		while let current = node {
			if let layer = current.layer, let drawn = layer.presentation(), drawn.opacity != layer.opacity { return true }
			node = current.superview
		}
		return false
	}
}
