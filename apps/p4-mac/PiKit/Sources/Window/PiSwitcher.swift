// The Pi switcher: a menu in the title bar at the window's leading edge, after the window buttons (TitleBarLayout.swift,
// PiWindow.swift), always shown, also with one Pi: the window's Pi's state dot, its name and a chevron.
// It opens the menu of Pis (PiMenuContent.swift) with the window's Pi checked: a pick switches the window to that Pi; ⌥
// held as it is picked opens it in a new window instead. It is the bar's, above the page and its cover, so a window
// whose Pi does not answer can switch.
//
// The pick goes through a binding of its own, not one to the window's value by key path: its setter reads the pick's
// event first, and with ⌥ opens a window rather than setting anything (`pick(_:in:with:)`).
//
// The page learns its rectangle as the region `pi-switcher` (SafeAreas.swift), measured as the window buttons are: the
// app reads the frame of its hosting view in the title bar (`NSWindow.piSwitcher`), found by its identifier.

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
			// The dot clear of the capsule's rounded end, the capsule as tall as a toolbar item's.
			.padding(.leading, 4)
			.padding(.horizontal, 10)
			.frame(height: 34)
			.contentShape(.capsule)
		}
		// Drawn as a toolbar item is, a glass capsule: the button style draws no bezel of its own, and the label all
		// of it, dot and chevron included (a menu's own styles draw only its label's text and first image).
		.menuStyle(.button)
		.buttonStyle(.plain)
		.menuIndicator(.hidden)
		.glassEffect(.regular.interactive(), in: .capsule)
		.accessibilityLabel(Text("Switch Pi", bundle: .module))
		.accessibilityValue(Text(verbatim: Self.value(name, pi?.state ?? .unknown)))
	}

	/// What accessibility says of the switcher, closed: its Pi's name and its state's words, "dev, Starting" (the dots
	/// of a starting and a running Pi are both green).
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
	/// The switcher's hosting view in the title bar.
	static let piSwitcher = NSUserInterfaceItemIdentifier("pi-switcher")
}

extension NSWindow {
	/// The Pi switcher as drawn: its hosting view in the title bar (TitleBarLayout.swift), if the window has one.
	///
	/// The title bar's, so also while the bar lives in a window of its own over a full-screen window.
	var piSwitcher: NSView? {
		standardWindowButton(.closeButton)?.superview?.superview?.subviews.first { $0.identifier == .piSwitcher }
	}
}
