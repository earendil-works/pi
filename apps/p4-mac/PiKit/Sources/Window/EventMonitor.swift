// The app's own look at the events it dispatches, before any view gets them (a local event monitor, public API; where
// an event is on the page: NSWindow+PagePoint.swift). Window dragging (TitlebarDrag) and the full-screen bar's clicks
// (FullScreenClickForwarder) take mouse events no view in the window can: AppKit hands the title bar's row to the web
// view, or to the full-screen bar's window, without asking the views above the page; window dragging looks at the keys
// too (the Window menu's shortcuts).

import AppKit

/// A local monitor of `types`: `handle` gets each event and returns it to let it through, or `nil` to take it.
@MainActor
final class EventMonitor {
	private var monitor: Any?

	init(_ types: NSEvent.EventTypeMask, handle: @escaping @MainActor (NSEvent) -> NSEvent?) {
		monitor = NSEvent.addLocalMonitorForEvents(matching: types) { event in
			// Local monitors run on the main thread, in the app's event dispatch.
			nonisolated(unsafe) let event = event
			nonisolated(unsafe) var result: NSEvent?
			MainActor.assumeIsolated { result = handle(event) }
			return result
		}
	}

	/// Stops looking.
	func stop() {
		if let monitor { NSEvent.removeMonitor(monitor) }
		monitor = nil
	}
}
