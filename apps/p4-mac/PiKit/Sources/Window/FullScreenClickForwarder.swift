// Clicks and scrolls on the page's part of the full-screen bar's row, passed on to the page in the transparent mode
// (FullScreenBar.swift), with public API only. While the bar is on screen, its window takes every mouse event in its
// row; the app looks at its mouse events first (EventMonitor): a press of any button or a scroll for the bar's window
// (the window holding our window buttons while in full screen, found without its class name) at a point of the titlebar
// area is made again for the page's window at the same screen point and sent there instead, its button and movement or
// its scroll's deltas and phases kept. Each button's drags and release follow its own press, while another button may
// be pressed too; none is followed past the window's full screen. A press on a window button is AppKit's, also while
// the page's titlebar area reaches under the buttons as they fade (`NSWindow.windowButton(at:)`). The mouse's side
// buttons are not passed on: they go through the page's history (PageShortcuts.swift). Neither the pointer's moves
// nor gestures are passed on: WebKit drops a move made for its window while another window is under the pointer
// (Opus, review round 9: measured), and AppKit makes gestures for no window of the app's choosing; the page shows no
// hover, tooltip or cursor of its own in the bar's row (README, "Known limits").

import AppKit

@MainActor
final class FullScreenClickForwarder {
	private weak var window: NSWindow?
	private var monitor: EventMonitor?
	private lazy var observers = Observers(self)
	/// The titlebar area, in the page's viewport.
	var area: CGRect = .zero
	/// The buttons (their numbers) whose press was passed on: each one's drags and release follow it.
	private var forwarding: Set<Int> = []

	/// What the monitor looks at: every button's presses, drags and releases, and the scrolls.
	static let events: NSEvent.EventTypeMask = [
		.leftMouseDown, .leftMouseUp, .leftMouseDragged, .rightMouseDown, .rightMouseUp, .rightMouseDragged,
		.otherMouseDown, .otherMouseUp, .otherMouseDragged, .scrollWheel,
	]

	/// Passes the clicks and scrolls of the full-screen bar of `window` on to the page.
	init(window: NSWindow) {
		self.window = window
		monitor = EventMonitor(Self.events) { [weak self] event in
			guard let self else { return event }
			return self.handle(event)
		}
		// A press held while the window left full screen: its release went elsewhere, also when no mouse event came
		// before full screen again (left and entered by keyboard: Astra, review round 16).
		observers.observe(.didExitFullScreen, of: window) { $0.forwarding.removeAll() }
	}

	/// Stops passing clicks on.
	func stop() {
		monitor?.stop()
		observers.removeAll()
		forwarding.removeAll()
	}

	/// The monitor's look at `event`: `nil` once it is passed on, else the event to let through.
	func handle(_ event: NSEvent) -> NSEvent? {
		guard let window else { return event }
		guard window.styleMask.contains(.fullScreen) else {
			// A press held while the window left full screen: its release went elsewhere.
			forwarding.removeAll()
			return event
		}
		guard let source = event.window, source !== window, window.standardWindowButton(.closeButton)?.window === source
		else { return event }
		// The mouse's side buttons go through the page's history instead (PageShortcuts.swift).
		if event.type.isOtherMouse, PageShortcuts.sideButton(event.buttonNumber) != nil { return event }
		let inWindow = window.convertPoint(fromScreen: source.convertPoint(toScreen: event.locationInWindow))
		switch event.type {
		case .leftMouseDown, .rightMouseDown, .otherMouseDown:
			guard isPage(inWindow, of: window) else {
				forwarding.remove(event.buttonNumber)
				return event
			}
			forwarding.insert(event.buttonNumber)
		case .scrollWheel:
			guard isPage(inWindow, of: window) else { return event }
		case .leftMouseDragged, .rightMouseDragged, .otherMouseDragged:
			guard forwarding.contains(event.buttonNumber) else { return event }
		case .leftMouseUp, .rightMouseUp, .otherMouseUp:
			guard forwarding.remove(event.buttonNumber) != nil else { return event }
		default:
			return event
		}
		guard let copy = event.made(for: window, at: inWindow) else { return event }
		window.sendEvent(copy)
		return nil
	}

	/// Whether a press or a scroll at `point` (in the coordinates of `window`) is the page's: in the transparent mode,
	/// in the titlebar area, on none of the window's buttons (AppKit's, also while they fade).
	private func isPage(_ point: NSPoint, of window: NSWindow) -> Bool {
		guard FullScreenBar.current == .transparent, let point = window.pagePoint(point), area.contains(point) else {
			return false
		}
		return !window.windowButton(at: point)
	}
}

extension NSEvent {
	/// This mouse or scroll event made again for `window` at `location` (in its coordinates), its button and movement
	/// kept, or a scroll's deltas and phases.
	///
	/// AppKit makes scroll events for no window of the app's choosing: one is a mouse event for the window turned into
	/// a scroll (its Core Graphics event's type and scroll fields).
	@MainActor fileprivate func made(for window: NSWindow, at location: NSPoint) -> NSEvent? {
		let scroll = type == .scrollWheel
		// A scroll has no event number, click count or pressure (AppKit raises when asked for them).
		guard
			let made = NSEvent.mouseEvent(
				with: scroll ? .mouseMoved : type, location: location, modifierFlags: modifierFlags,
				timestamp: timestamp,
				windowNumber: window.windowNumber, context: nil, eventNumber: scroll ? 0 : eventNumber,
				clickCount: scroll ? 0 : clickCount, pressure: scroll ? 0 : pressure),
			let original = cgEvent, let copy = made.cgEvent?.copy()
		else { return nil }
		if scroll {
			copy.type = .scrollWheel
			for field in Self.scrollFields {
				copy.setIntegerValueField(field, value: original.getIntegerValueField(field))
			}
			for field in Self.fixedScrollFields {
				copy.setDoubleValueField(field, value: original.getDoubleValueField(field))
			}
		} else {
			copy.setIntegerValueField(
				.mouseEventButtonNumber, value: original.getIntegerValueField(.mouseEventButtonNumber))
			// A drag's movement, which the page reads as `movementX` and `movementY`.
			for field in [CGEventField.mouseEventDeltaX, .mouseEventDeltaY] {
				copy.setDoubleValueField(field, value: original.getDoubleValueField(field))
			}
		}
		return NSEvent(cgEvent: copy)
	}

	/// A scroll's integer fields: its deltas in lines and points, whether it is a trackpad's, its phases.
	private static let scrollFields: [CGEventField] = [
		.scrollWheelEventDeltaAxis1, .scrollWheelEventDeltaAxis2, .scrollWheelEventDeltaAxis3,
		.scrollWheelEventPointDeltaAxis1, .scrollWheelEventPointDeltaAxis2, .scrollWheelEventPointDeltaAxis3,
		.scrollWheelEventIsContinuous, .scrollWheelEventScrollPhase, .scrollWheelEventMomentumPhase,
		.scrollWheelEventScrollCount, .scrollWheelEventInstantMouser,
	]

	/// A scroll's fractional deltas.
	private static let fixedScrollFields: [CGEventField] = [
		.scrollWheelEventFixedPtDeltaAxis1, .scrollWheelEventFixedPtDeltaAxis2, .scrollWheelEventFixedPtDeltaAxis3,
	]
}

extension NSEvent.EventType {
	/// Whether this is a press, a drag or a release of a mouse button other than the left and the right one.
	fileprivate var isOtherMouse: Bool {
		self == .otherMouseDown || self == .otherMouseDragged || self == .otherMouseUp
	}
}
