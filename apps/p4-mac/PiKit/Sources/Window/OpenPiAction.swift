// The environment's action that opens a Pi in a window, as SwiftUI's own actions are made: data (SwiftUI's `openWindow`
// and the app's open windows) and `callAsFunction`, no stored closure. A new window (⌥ in the switcher, File › New
// Window for Pi), or the window already showing the Pi, which `openWindow` brings forward when given its value (the
// Dock's menu: SwiftUI's WindowGroup documentation, "If a window with a binding to the same value … already appears …
// the system brings the existing window to the front"), else a new one. Or a place on a Pi's page in a new window
// (Sign In to Radius…, PiMenuContent.swift).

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

	/// Opens the Pi `pi` in `placement`.
	@MainActor
	public func callAsFunction(_ pi: Pi.ID, _ placement: Placement = .newWindow) {
		openWindow(value: windows.window(for: pi, placement))
	}

	/// Opens `location`, a place on a Pi's page, in a new window.
	@MainActor
	func callAsFunction(_ location: PiLocation) {
		openWindow(value: PiWindow.Value(at: location))
	}
}

extension EnvironmentValues {
	/// Opens a Pi in a window: none outside a window of the app.
	@Entry public var openPi: OpenPiAction?
}
