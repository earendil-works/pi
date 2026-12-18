// The environment's action that opens a Pi in a window, as SwiftUI's own actions are made: data (SwiftUI's `openWindow`
// and the app's open windows) and `callAsFunction`, no stored closure. A new window (⌥ in the switcher, the Dock's menu
// or the menu bar item), or the window already showing the Pi, which `openWindow` brings forward when given its value
// (the Dock's menu: SwiftUI's WindowGroup documentation, "If a window with a binding to the same value … already
// appears … the system brings the existing window to the front"), else a new one. From the menu bar item, the app may
// be in the background, with no Dock icon: it tells the app's background (Background.swift) first, which brings the
// Dock icon back and the app forward (a click in the menu bar does not activate the app). A link (LinkOpener.swift)
// opens a fresh page of its Pi at its route: the app's open windows carry the route to the window (OpenWindows.swift).

import SwiftUI

/// Opens a Pi in a window.
public struct OpenPiAction {
	/// Which window shows the Pi.
	public enum Placement: Sendable {
		/// A new window.
		case newWindow
		/// The window showing it already, brought forward, else a new one.
		case existingOrNew
	}

	/// Opens the windows.
	let openWindow: OpenWindowAction
	/// The open windows, which say the one showing a Pi.
	let windows: OpenWindows
	/// The app's background, told before a window opens: the menu bar item's; none where the app is in the Dock
	/// anyway (a window's, the menu bar's menus, the Dock's menu).
	var background: Background? = nil

	/// Opens the Pi `pi` in `placement`, at `route` when given (a link's): a new window loads it first, one already
	/// showing that Pi makes its page anew there.
	@MainActor
	public func callAsFunction(_ pi: Pi.ID, _ placement: Placement = .newWindow, route: String? = nil) {
		background?.windowOpening()
		let value = windows.window(for: pi, placement)
		if let route { windows.link(of: value.window).ask(LinkedPage(pi: pi, route: route)) }
		openWindow(value: value)
	}
}

extension EnvironmentValues {
	/// Opens a Pi in a window: none outside a window of the app.
	@Entry public var openPi: OpenPiAction?
}
