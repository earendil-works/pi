// The File menu's windows (ERNDL-1693, part A): New Window (⌘N) opens a window on the Pi of the window in front, else
// on the default Pi (ERNDL-1107, open decision 2); New Window for Pi lists the Pis (PiMenuContent.swift), a pick
// opening a new window on it. The directory refreshes as File opens (any menu's tracking, PiDirectory.swift): SwiftUI
// tells the commands nothing of it (the menu spike, row 2a). Commands are outside every window's environment: they get
// the directory and the open windows through their initializer.

import SwiftUI

/// The File menu's windows.
public struct PiCommands: Commands {
	private let directory: PiDirectory
	private let windows: OpenWindows
	/// The Pi of the window in front, if a window of the app is.
	@FocusedValue(\.windowPi) private var windowPi
	@Environment(\.openWindow) private var openWindow

	/// The commands opening the Pis of `directory`, the open windows `windows`.
	public init(directory: PiDirectory, windows: OpenWindows) {
		self.directory = directory
		self.windows = windows
	}

	/// New Window and New Window for Pi, in File after its first group.
	public var body: some Commands {
		let open = OpenPiAction(openWindow: openWindow, windows: windows)
		CommandGroup(replacing: .newItem) {
			Button(String(localized: "New Window", bundle: .module)) { open(windowPi ?? .defaultPi) }
				.keyboardShortcut("n")
		}
		CommandGroup(after: .newItem) {
			Menu(String(localized: "New Window for Pi", bundle: .module)) {
				PiMenuContent(directory: directory, pick: .open(open, .newWindow))
			}
		}
	}
}
