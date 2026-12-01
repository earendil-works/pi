// Clicks and scrolls on the page's part of the full-screen bar's row, passed on to the page in the transparent mode
// (FullScreenBar.swift), with public API only. While the bar is on screen, its window takes every mouse event in its
// row; the app looks at its mouse events first (MouseMonitor): a press of any button or a scroll for the bar's window
// (the window holding our window buttons while in full screen, found without its class name) at a point of the titlebar
// area is made again for the page's window at the same screen point and sent there instead, its button and its scroll's
// deltas and phases kept. A press's drags and its release follow it. Presses on the window buttons are left alone, also
// while the page's titlebar area reaches under them as they fade in (`SafeAreas.measured`): no point of the app's own
// controls (the safe areas' regions) is passed on. The pointer's moves are not passed on: the page shows no hover,
// tooltip or cursor of its own in the bar's row (README, "Known limits").
import AppKit

@MainActor
final class FullScreenClickForwarder {
	private weak var window: NSWindow?
	private var monitor: MouseMonitor?
	/// The safe areas: the titlebar area and the app's controls in it, in the page's viewport.
	var areas = SafeAreas()
	/// The button of a mouse-down passed on: its drags and its mouse-up follow it.
	private var forwarding: NSEvent.EventType?

	/// Passes `window`'s full-screen bar's clicks and scrolls on to the page.
	init(window: NSWindow) {
		self.window = window
		let types: NSEvent.EventTypeMask = [
			.leftMouseDown, .leftMouseUp, .leftMouseDragged, .rightMouseDown, .rightMouseUp, .rightMouseDragged,
			.otherMouseDown, .otherMouseUp, .otherMouseDragged, .scrollWheel,
		]
		monitor = MouseMonitor(types) { [weak self] event in
			guard let self else { return event }
			return self.handle(event)
		}
	}

	/// Stops passing clicks on.
	func stop() {
		monitor?.stop()
	}

	/// The monitor's look at `event`: `nil` once it is passed on, else the event to let through.
	func handle(_ event: NSEvent) -> NSEvent? {
		guard let window, window.styleMask.contains(.fullScreen), let source = event.window, source !== window,
			window.standardWindowButton(.closeButton)?.window === source
		else { return event }
		// Only in the transparent mode; a drag already passed on finishes even if the mode changed meanwhile.
		guard FullScreenBar.current == .transparent || forwarding != nil else { return event }
		let inWindow = window.convertPoint(fromScreen: source.convertPoint(toScreen: event.locationInWindow))
		switch event.type {
		case .leftMouseDown, .rightMouseDown, .otherMouseDown:
			guard isPage(inWindow, of: window) else { return event }
			forwarding = event.type
		case .scrollWheel:
			guard isPage(inWindow, of: window) else { return event }
		case .leftMouseDragged, .leftMouseUp:
			guard forwarding == .leftMouseDown else { return event }
			if event.type == .leftMouseUp { forwarding = nil }
		case .rightMouseDragged, .rightMouseUp:
			guard forwarding == .rightMouseDown else { return event }
			if event.type == .rightMouseUp { forwarding = nil }
		case .otherMouseDragged, .otherMouseUp:
			guard forwarding == .otherMouseDown else { return event }
			if event.type == .otherMouseUp { forwarding = nil }
		default:
			return event
		}
		guard let copy = event.made(for: window, at: inWindow) else { return event }
		window.sendEvent(copy)
		return nil
	}

	/// Whether `point` (in `window`'s coordinates) is the page's: in the titlebar area, on none of the app's controls.
	private func isPage(_ point: NSPoint, of window: NSWindow) -> Bool {
		guard let point = window.pagePoint(point), areas.titlebarArea.contains(point) else { return false }
		return !areas.regions.contains { $0.rect.contains(point) }
	}
}

extension NSEvent {
	/// This mouse or scroll event made again for `window` at `location` (in its coordinates), its button kept, or a
	/// scroll's deltas and phases. AppKit makes scroll events for no window of the app's choosing: one is a mouse event
	/// for the window turned into a scroll (its Core Graphics event's type and scroll fields).
	@MainActor fileprivate func made(for window: NSWindow, at location: NSPoint) -> NSEvent? {
		let scroll = type == .scrollWheel
		// A scroll has no event number, click count or pressure (AppKit raises when asked for them).
		guard let made = NSEvent.mouseEvent(
			with: scroll ? .mouseMoved : type, location: location, modifierFlags: modifierFlags, timestamp: timestamp,
			windowNumber: window.windowNumber, context: nil, eventNumber: scroll ? 0 : eventNumber,
			clickCount: scroll ? 0 : clickCount, pressure: scroll ? 0 : pressure),
			let original = cgEvent, let copy = made.cgEvent?.copy()
		else { return nil }
		if scroll {
			copy.type = .scrollWheel
			for field in Self.scrollFields { copy.setIntegerValueField(field, value: original.getIntegerValueField(field)) }
			for field in Self.fixedScrollFields { copy.setDoubleValueField(field, value: original.getDoubleValueField(field)) }
		} else {
			copy.setIntegerValueField(.mouseEventButtonNumber, value: original.getIntegerValueField(.mouseEventButtonNumber))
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
