// Measures what the window's native controls cover and turns it into the page's safe areas (SafeAreas.swift).
//
// The controls are the system's own: the window buttons in the title bar, which the page fills (a full-size content
// view with a transparent title bar), and the Pi switcher beside them (PiSwitcher.swift: `NSWindow.piSwitcher`).
// The title bar's layout places them (TitleBarLayout.swift), and the system lays them out and animates them too (full
// screen, the menu bar sliding in over a full-screen window, the window buttons fading in and out there), so the
// tracker never computes positions: it reads the frames they ended up with, in screen coordinates, because in full
// screen the title bar lives in a window of its own that moves down with the menu bar, and how opaque the buttons are
// drawn this frame, so the page's top bar makes room for them as they fade in and takes it back as they fade out
// (`SafeAreas.measured`).
//
// Timing: a resize (also of the content's layout), full-screen transitions and each layout of the title bar arrive as
// notifications, the Debug menu's mode as a defaults change, the switcher's own frame (its width follows the Pi's name)
// as its view's frame changes. Nothing announces the menu bar sliding in over a full-screen window, nor the end of a
// fade, so while in full screen (or on the way), and while the window buttons fade, a display link reads the frames on
// every frame and the page follows the system's own animation. A change is reported once.

import AppKit
import QuartzCore

@MainActor
final class ChromeTracker: NSObject {
	private weak var window: NSWindow?
	private lazy var observers = Observers(self)
	private var displayLink: CADisplayLink?
	private var transitioning = false
	private let background = FullScreenBackground()
	/// The switcher's view whose frame changes are followed.
	private weak var switcher: NSView?
	/// Its frame's changes, followed: replaced with each new switcher view.
	private var switcherFrame: Observers<ChromeTracker>?
	/// The safe areas reported last.
	private(set) var current: SafeAreas?

	/// Gets every change of the safe areas, once per change.
	var onChange: ((SafeAreas) -> Void)?

	/// Follows `window` until `detach`.
	func attach(_ window: NSWindow) {
		self.window = window
		observers.observe(.didResize, of: window) { $0.update() }
		for notification in [WindowNotification.willEnterFullScreen, .willExitFullScreen] {
			observers.observe(notification, of: window) { $0.transition(started: true) }
		}
		for notification in [WindowNotification.didEnterFullScreen, .didExitFullScreen] {
			observers.observe(notification, of: window) { $0.transition(started: false) }
		}
		// The Debug menu's full-screen bar.
		observers.observe(UserDefaults.didChangeNotification, object: nil) { $0.update() }
		// The title bar's height changes without a resize (a toolbar added, full screen).
		observers.observe(\.contentLayoutRect, of: window) { $0.update() }
		// The window buttons and the switcher placed anew.
		observers.observe(.titleBarLaidOut, object: window) { $0.update() }
		update()
	}

	/// Stops following: the window closed.
	///
	/// What it measured and a full-screen transition it was in are its own: the next window starts with neither, and
	/// its first measurement is a change, also at the same size.
	func detach() {
		observers.removeAll()
		switcher = nil
		switcherFrame = nil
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
		let buttonViews = window.windowButtons
		let buttons = buttonViews.compactMap { local($0, in: window, content: content) }.reduce(CGRect.null) {
			$0.union($1)
		}
		// The bar the buttons sit in: their container, the title bar view.
		let bar = local(buttonViews.first?.superview, in: window, content: content)
		let shown = buttonViews.first?.drawnOpacity ?? 0
		// The one followed while it is in a window, else the title bar's (a look through its views, not each frame).
		let switcherView = switcher?.window != nil ? switcher : window.piSwitcher
		if let switcherView, switcherView !== switcher { follow(switcherView) }
		// A fade under way is followed to its end, also after the last event, which may come mid-fade (opus, review
		// round 6).
		followFrames(transitioning || fullScreen || buttonViews.first?.isFading == true)
		let measured = SafeAreas.measured(
			viewport: content.bounds.size, bar: bar, buttons: buttons.isNull ? nil : buttons, shown: shown,
			switcher: local(switcherView, in: window, content: content),
			leading: window.windowTitlebarLayoutDirection == .rightToLeft ? .right : .left)
		let areas = fullScreen && mode == .opaque ? measured.underOpaqueBar(width: content.bounds.width) : measured
		guard areas != current else { return }
		current = areas
		onChange?(areas)
	}

	/// Follows the frame of the switcher's `view`: the first one and each new one, instead of the one before.
	private func follow(_ view: NSView) {
		switcher = view
		view.postsFrameChangedNotifications = true
		let frame = Observers(self)
		frame.observe(NSView.frameDidChangeNotification, object: view) { $0.update() }
		switcherFrame = frame
	}

	/// The frame of `view` in the content view's top-left coordinates, while it is shown (more than 1% opaque on
	/// screen) and inside the window.
	///
	/// A view of the window itself counts also before the window is on screen (attached before it is ordered in, which
	/// sends no resize); one in the full-screen bar's own window only while that window is (the bar is away otherwise).
	private func local(_ view: NSView?, in window: NSWindow, content: NSView) -> CGRect? {
		guard let view, let host = view.window, host === window || host.isVisible, !view.isHiddenOrHasHiddenAncestor,
			view.drawnOpacity > 0.01
		else { return nil }
		let screen = host.convertToScreen(view.convert(view.bounds, to: nil))
		var rect = content.convert(window.convertFromScreen(screen), from: nil)
		let size = content.bounds.size
		if !content.isFlipped { rect.origin.y = size.height - rect.maxY }
		let visible = rect.intersection(CGRect(origin: .zero, size: size))
		return visible.width >= 1 && visible.height >= 1 ? rect : nil
	}
}
