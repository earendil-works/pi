// Clicks on the page's part of the full-screen bar's row, passed on to the page in the transparent mode
// (FullScreenBar.swift), with public API only. While the bar is on screen, its window takes every click in its row; the
// app looks at its mouse events first (MouseMonitor): one for the bar's window (the window holding our window buttons
// while in full screen, found without its class name) at a point of the titlebar area is made again for the page's
// window at the same screen point and sent there instead. Its drags and its mouse-up follow it. Clicks on the window
// buttons are left alone: the titlebar area starts beside them.
import AppKit

@MainActor
final class FullScreenClickForwarder {
	private weak var window: NSWindow?
	private var monitor: MouseMonitor?
	/// The titlebar area, in the page's viewport.
	var area: CGRect = .zero
	/// The button of a mouse-down passed on: its drags and its mouse-up follow it.
	private var forwarding: NSEvent.EventType?

	/// Passes `window`'s full-screen bar's clicks on to the page.
	init(window: NSWindow) {
		self.window = window
		let types: NSEvent.EventTypeMask = [.leftMouseDown, .leftMouseUp, .leftMouseDragged, .rightMouseDown, .rightMouseUp, .rightMouseDragged]
		monitor = MouseMonitor(types) { [weak self] event in
			guard let self else { return event }
			return self.handle(event)
		}
	}

	/// Stops passing clicks on.
	func stop() {
		monitor?.stop()
	}

	private func handle(_ event: NSEvent) -> NSEvent? {
		guard let window, window.styleMask.contains(.fullScreen), let source = event.window, source !== window,
			window.standardWindowButton(.closeButton)?.window === source
		else { return event }
		// Only in the transparent mode; a drag already passed on finishes even if the mode changed meanwhile.
		guard FullScreenBar.current == .transparent || forwarding != nil else { return event }
		let inWindow = window.convertPoint(fromScreen: source.convertPoint(toScreen: event.locationInWindow))
		switch event.type {
		case .leftMouseDown, .rightMouseDown:
			guard let point = window.pagePoint(inWindow), area.contains(point) else { return event }
			forwarding = event.type
		case .leftMouseDragged, .leftMouseUp:
			guard forwarding == .leftMouseDown else { return event }
			if event.type == .leftMouseUp { forwarding = nil }
		case .rightMouseDragged, .rightMouseUp:
			guard forwarding == .rightMouseDown else { return event }
			if event.type == .rightMouseUp { forwarding = nil }
		default:
			return event
		}
		guard let copy = NSEvent.mouseEvent(
			with: event.type, location: inWindow, modifierFlags: event.modifierFlags, timestamp: event.timestamp,
			windowNumber: window.windowNumber, context: nil, eventNumber: event.eventNumber, clickCount: event.clickCount,
			pressure: event.pressure)
		else { return event }
		window.sendEvent(copy)
		return nil
	}
}
