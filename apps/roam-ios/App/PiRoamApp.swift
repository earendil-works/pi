import RemotePis
import RoamShell
import SwiftUI

@main
struct PiRoamApp: App {
	init() { AppModel.shared.launched() }

	var body: some Scene {
		WindowGroup(for: WindowValue.self) { $value in
			RoamWindow(value: $value, app: .shared)
		} defaultValue: {
			WindowValue(pi: AppModel.shared.lastPi)
		}
		.commands { RoamCommands() }
	}
}

/// The scene value, which SwiftUI stores to restore the window.
struct WindowValue: Codable, Hashable {
	/// Keeps the values of two windows on the same Pi different.
	///
	/// SwiftUI shows the open window again for an equal value.
	var window = UUID()
	var pi: RemotePiID?
}

extension WindowValue {
	/// Reads what it can, and never throws: SwiftUI crashes on a stored value that does not decode, at every launch.
	init(from decoder: any Decoder) {
		let values = try? decoder.container(keyedBy: CodingKeys.self)
		self.init(
			window: (try? values?.decode(UUID.self, forKey: .window)) ?? UUID(),
			pi: try? values?.decode(RemotePiID.self, forKey: .pi))
	}
}

struct RoamCommands: Commands {
	@FocusedValue(\.roamWindow) private var window

	var body: some Commands {
		CommandMenu("History") {
			Button("Home") { window?.page?.goHome() }.keyboardShortcut("h", modifiers: [.command, .shift])
				.disabled(window?.page?.isShown != true)
			Button("Back") { window?.page?.goBack() }.keyboardShortcut("[").disabled(window?.page?.canGoBack != true)
			Button("Forward") { window?.page?.goForward() }.keyboardShortcut("]")
				.disabled(window?.page?.canGoForward != true)
		}
		CommandGroup(after: .toolbar) {
			Button("Reload") { window?.page?.reload() }.keyboardShortcut("r").disabled(
				window?.page?.canReload != true)
			Button("Show Downloads") { window?.sheet = .downloads }
				.keyboardShortcut("l", modifiers: [.command, .option]).disabled(window?.page == nil)
			Button("Switch Pi…") { window?.sheet = .pis }.keyboardShortcut("k", modifiers: [.command, .shift])
				.disabled(window == nil)
		}
	}
}

extension FocusedValues {
	@Entry var roamWindow: WindowModel?
}
