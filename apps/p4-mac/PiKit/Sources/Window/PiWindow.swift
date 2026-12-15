// A window of the app: its value, the window and its Pi, which SwiftUI keeps for state restoration and gives back at
// relaunch ("SwiftUI persists the value of the binding for the purposes of state restoration, and reapplies the same
// value when restoring the window", WindowGroup's documentation), so each window comes back on its Pi; the page of that
// Pi (PiPage.swift), made anew for each Pi the window switches to (`.id`), the page before dropped; the transparent
// title bar, no toolbar (for the smaller window corner of a window without one), its window buttons centred in a bar as
// tall as the page's top bar and the Pi switcher after them (TitleBarLayout.swift, PiSwitcher.swift); its title, the
// Pi's name (the Window menu, Mission Control, the Dock's window list), hidden.
//
// The window's own UUID is in its value because SwiftUI brings forward a window that already has the value `openWindow`
// is given (same page: "If a window with a binding to the same value … already appears … the system brings the existing
// window to the front"), and a Pi may have several windows. Switching the window's Pi changes `pi` only. The window
// remembers, in memory, the last route it showed of each Pi: switching back loads it. It tells the app's open windows
// (OpenWindows.swift) its value while it is open, and its Pi to the menu bar's commands while it is in front
// (`windowPi`).

import AppKit
import SwiftUI

/// A window of the app: the page of its Pi under the bar.
public struct PiWindow: View {
	/// A window and the Pi it shows.
	///
	/// A stored format (SwiftUI's state restoration keeps it): a field renamed is a window restored on the default Pi.
	public struct Value: Codable, Hashable, Sendable {
		/// The window, apart from every other window, also of the same Pi.
		public let window: UUID
		/// The Pi it shows.
		public var pi: Pi.ID

		/// A new window on the Pi `pi` names.
		public init(pi: Pi.ID) {
			window = UUID()
			self.pi = pi
		}
	}

	@Binding private var value: Value
	/// The route the window last showed of each Pi.
	@State private var routes: [Pi.ID: String] = [:]
	/// The app's open windows (the app gives them), if any.
	@Environment(OpenWindows.self) private var windows: OpenWindows?
	/// The app's directory of Pis (the app gives it), if any.
	@Environment(PiDirectory.self) private var directory: PiDirectory?
	@Environment(\.openWindow) private var openWindow

	/// The window whose value is `value`.
	public init(value: Binding<Value>) {
		_value = value
	}

	/// The page of the window's Pi under the bar.
	public var body: some View {
		let openPi = windows.map { OpenPiAction(openWindow: openWindow, windows: $0) }
		PiPage(pi: value.pi, route: $routes[value.pi])
			.id(value.pi)
			// The switcher is hosted in the title bar, out of this view's tree: it gets what it reads here.
			.background(
				TitleBar(
					switcher: PiSwitcher(value: $value).environment(directory).environment(\.openPi, openPi))
			)
			// A Pi of this Mac is named by its identity: the window follows no listing for it.
			.navigationTitle(Text(verbatim: value.pi.name))
			.focusedSceneValue(\.windowPi, value.pi)
			.environment(\.openPi, openPi)
			.onAppear { windows?.show(value) }
			.onChange(of: value) { windows?.show(value) }
			.onDisappear { windows?.close(value) }
	}
}

/// The window's title bar (TitleBarLayout.swift), laid out once the view is in the window, showing `switcher`.
private struct TitleBar<Switcher: View>: NSViewRepresentable {
	let switcher: Switcher

	func makeCoordinator() -> TitleBarLayout<Switcher> { TitleBarLayout(switcher: switcher) }

	func makeNSView(context: Context) -> NSView {
		let view = AccessorView()
		view.onWindow = { [layout = context.coordinator] window in
			if let window { layout.attach(window) } else { layout.detach() }
		}
		return view
	}

	func updateNSView(_ view: NSView, context: Context) {
		context.coordinator.switcher.rootView = switcher
	}

	static func dismantleNSView(_ view: NSView, coordinator: TitleBarLayout<Switcher>) {
		coordinator.detach()
	}

	/// Tells which window it is in, as it moves in and out.
	private final class AccessorView: NSView {
		var onWindow: ((NSWindow?) -> Void)?

		override func viewDidMoveToWindow() {
			super.viewDidMoveToWindow()
			onWindow?(window)
		}

		override func hitTest(_ point: NSPoint) -> NSView? { nil }
	}
}

extension FocusedValues {
	/// The Pi of the window in front, for the menu bar's commands.
	@Entry public var windowPi: Pi.ID?
}
