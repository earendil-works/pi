// The app's open windows (ERNDL-1693, structure v2), by their values only: each window tells its value as it appears
// and as it switches its Pi, and takes it back as it goes (PiWindow.swift). Opening a Pi asks it which window to open
// (OpenPiAction.swift): one already showing the Pi, which `openWindow` then brings forward, or a new one. It holds no
// window: SwiftUI finds the window by its value.

import Observation

/// The app's open windows, by their values.
@MainActor
@Observable
public final class OpenWindows {
	/// The values of the open windows, the latest shown last.
	private(set) var values: [PiWindow.Value] = []

	/// The open windows of none.
	public init() {}

	/// The window of `value` is open, showing its Pi: shown last.
	func show(_ value: PiWindow.Value) {
		values.removeAll { $0.window == value.window }
		values.append(value)
	}

	/// The window of `value` went.
	func close(_ value: PiWindow.Value) {
		values.removeAll { $0.window == value.window }
	}

	/// The value of a window showing the Pi `pi`: the one that showed it latest; none if no open window does.
	func showing(_ pi: Pi.ID) -> PiWindow.Value? {
		values.last { $0.pi == pi }
	}

	/// The window to open on the Pi `pi` in `placement`: one showing it already, for `existingOrNew`, else a new one.
	func window(for pi: Pi.ID, _ placement: OpenPiAction.Placement) -> PiWindow.Value {
		switch placement {
		case .existingOrNew: showing(pi) ?? PiWindow.Value(pi: pi)
		case .newWindow: PiWindow.Value(pi: pi)
		}
	}
}
