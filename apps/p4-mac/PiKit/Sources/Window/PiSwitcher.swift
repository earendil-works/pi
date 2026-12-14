// The Pi switcher (ERNDL-1693, decision A1): a toolbar menu at the window's leading edge, after the window buttons
// (`ToolbarItem(placement: .navigation)`, PiWindow.swift), always shown, also with one Pi: the window's Pi's state dot,
// its name and a chevron. It opens the menu of Pis (PiMenuContent.swift) with the window's Pi checked: a pick switches
// the window to that Pi; ⌥ held as it is picked opens it in a new window instead. It is the bar's, above the page and
// its cover, so a window whose Pi does not answer can switch.
//
// The pick goes through a binding of its own, not one to the window's value by key path: its setter reads the pick's
// event first, and with ⌥ opens a window rather than setting anything (`pick(_:in:with:)`).
//
// The page learns its rectangle as the region `pi-switcher` (SafeAreas.swift), measured as the window buttons are:
// AppKit lays the toolbar out, so the app reads the frame of the toolbar item that holds the switcher
// (`NSWindow.piSwitcher`), found by a marker view on the menu, through public API only (`NSToolbarItem.view`; an item
// named by `ToolbarItem(id:)` would need a toolbar the person can customize). The marker is on the menu, not in its
// label: SwiftUI draws a menu's label as the button's title and image, and puts no view of it in the window (the menu
// spike, row 5).

import AppKit
import SwiftUI

/// The switcher of the window whose value is `value`.
struct PiSwitcher: View {
	@Binding var value: PiWindow.Value
	/// The app's directory of Pis (the app gives it), if any.
	@Environment(PiDirectory.self) private var directory: PiDirectory?
	@Environment(\.openPi) private var openPi

	var body: some View {
		let pi = directory?.pi(value.pi)
		let name = pi?.name ?? value.pi.name
		Menu {
			if let directory {
				PiMenuContent(
					directory: directory,
					pick: .window(
						Binding(
							get: { value.pi },
							set: { picked in
								switch Self.pick(picked, in: value.pi, with: NSApp.currentEvent) {
								case .switchTo(let pi): value.pi = pi
								case .open(let pi): openPi?(pi)
								case .none: break
								}
							})))
			}
		} label: {
			HStack(spacing: 6) {
				PiStateDot(state: pi?.state ?? .unknown, pulsing: true)
				Text(verbatim: name)
				Image(systemName: "chevron.down")
					.font(.caption2.weight(.semibold))
					.foregroundStyle(.secondary)
			}
		}
		.menuIndicator(.hidden)
		.background(SwitcherMarker())
		.accessibilityLabel(Text("Switch Pi", bundle: .module))
		.accessibilityValue(Text(verbatim: Self.value(name, pi?.state ?? .unknown)))
	}

	/// What accessibility says of the switcher, closed: its Pi's name and its state's words, "dev, Starting" (the dots
	/// of a starting and a running Pi are both green: Astra, ERNDL-1693's last review round).
	static func value(_ name: String, _ state: Pi.State) -> String {
		String(
			localized: "Pi switcher's value", defaultValue: "\(name), \(state.words)", bundle: .module,
			comment: "The Pi switcher's value: the Pi's name, its state")
	}

	/// What a pick does.
	enum Pick: Equatable {
		/// The window switches to the Pi.
		case switchTo(Pi.ID)
		/// A new window opens on the Pi.
		case open(Pi.ID)
	}

	/// What a pick of `picked` in the switcher of a window on `current` does, made with `event` (the pick's own): with
	/// ⌥ held a new window opens on it, else the window switches to it; its own Pi changes nothing.
	static func pick(_ picked: Pi.ID, in current: Pi.ID, with event: NSEvent?) -> Pick? {
		if PiMenuContent.asksForNewWindow(event) { return .open(picked) }
		return picked == current ? nil : .switchTo(picked)
	}
}

extension NSUserInterfaceItemIdentifier {
	/// The marker view on the switcher's menu.
	static let piSwitcher = NSUserInterfaceItemIdentifier("pi-switcher")
}

/// A view that marks the switcher's menu, for `NSWindow.piSwitcher` to find its toolbar item by.
private struct SwitcherMarker: NSViewRepresentable {
	func makeNSView(context: Context) -> NSView {
		let view = MarkerView()
		view.identifier = .piSwitcher
		return view
	}

	func updateNSView(_ view: NSView, context: Context) {}

	/// Takes no clicks: they are the menu's.
	private final class MarkerView: NSView {
		override func hitTest(_ point: NSPoint) -> NSView? { nil }
	}
}

extension NSWindow {
	/// The Pi switcher as drawn: the view of the window's toolbar item that holds its marker (the item's whole
	/// rectangle, as the bar draws it), if the window has one.
	///
	/// The toolbar's, so also while the bar lives in a window of its own over a full-screen window.
	var piSwitcher: NSView? {
		toolbar?.items.lazy.compactMap(\.view).first { $0.holdsSwitcherMarker }
	}
}

extension NSView {
	/// Whether the view or one under it is the switcher's marker.
	fileprivate var holdsSwitcherMarker: Bool {
		identifier == .piSwitcher || subviews.contains { $0.holdsSwitcherMarker }
	}
}
