// A Pi as a row of the menu bar item's menu (ERNDL-1220), laid out as the Wi-Fi menu lays out a network (owner,
// 2026-12-18): every row one height, the Pi's name where the menu's other titles start, using the row's whole width,
// and at the trailing side, for a Pi of This Mac, a switch showing whether something runs it (owner, 2026-12-18: no
// words of the state after the name; while the app's start or stop runs, the switch is disabled, showing where it
// goes). The state is the row's VoiceOver value and its help (`value`). A Pi that cannot open is a disabled row, greyed
// as AppKit greys a disabled item, highlighted and opened by no one, which the arrow keys skip (`opens`): a Pi the app
// cannot show, with its line saying why, and a stopped Pi with no switch, the Radius account's while it is offline
// (VoiceOver says so). The row is a SwiftUI view that the menu bar item hosts as an `NSMenuItem.view`
// (MenuBarItem.swift): SwiftUI's own menus draw a `Toggle` as a checked item, never a switch (measured on macOS 27:
// `NSHostingMenu`, as `MenuBarExtra` uses, turns a switch-styled `Toggle` into an item with a checkmark and no view,
// and splits a row's views into items of their own).
//
// A click on the row's name, or Return while it is highlighted, opens the Pi: the window showing it brought forward,
// else a new one; with ⌥, a new one (the menu bar item's pick, which also switches on a Pi of this Mac that does not
// run). The switch's area is no part of that click: the switch on starts the Pi and off stops it (LocalPis.swift), and
// nothing else, no window opened or brought forward, the menu left open to show the change; while the app's start or
// stop runs, the switch shows where it goes and is disabled. A build without a runtime (Debug) starts and stops no Pi:
// its switch is disabled, its help the command that does it in Terminal. AppKit draws no highlight for a view item, so
// the row draws one as the Wi-Fi menu does (a light rounded fill, the text in its label colour), for the item AppKit
// highlights by the pointer or the arrow keys (`MenuRowHighlight`, set by the menu bar item). AppKit says nothing of
// its menus' metrics, so the row's are measured on screen (`height`, the insets, the fill). For VoiceOver the row is a
// button named after the Pi with its state as the value, and the switch a switch named after the Pi (measured: a switch
// with its label hidden is a "toggle button" to accessibility, so it is represented by one with its label).

import AppKit
import SwiftUI

/// Which row of the menu bar item's menu is highlighted: AppKit's highlight of a view item, which the row draws.
@MainActor
@Observable
final class MenuRowHighlight {
	/// The highlighted row's Pi, if a row is highlighted.
	var pi: Pi.ID?
}

/// A Pi as a row of the menu bar item's menu.
struct PiMenuRow: View {
	/// The Pi it shows.
	let id: Pi.ID
	let directory: PiDirectory
	let localPis: LocalPis
	let highlight: MenuRowHighlight
	/// Opens the Pi: the row's click.
	let open: () -> Void

	var body: some View {
		let pi = directory.pi(id)
		// The listed Pi's name (a Radius Pi's as Radius names it, a Pi of This Mac's its chosen Radius name), its id's
		// only while the directory does not list it.
		let name = pi?.name ?? id.name
		let start = localPis.start(of: id)
		let opens = pi.map { Self.opens($0, switched: start != nil) } ?? false
		let value = Self.value(pi?.state ?? .unknown, start: start?.state, switched: start != nil)
		HStack(spacing: 0) {
			HStack(spacing: 8) {
				Text(verbatim: name)
					.foregroundStyle(opens ? AnyShapeStyle(.primary) : AnyShapeStyle(Self.disabledText))
				Spacer(minLength: 0)
				// The one line a row says: why it is disabled. A Pi's state is its switch's and VoiceOver's.
				if let pi, !pi.showable {
					Text(Self.cannotShow).font(.subheadline).foregroundStyle(Self.disabledText)
				}
			}
			.lineLimit(1)
			.padding(.leading, Self.titleInset)
			.padding(.trailing, start == nil ? Self.titleInset : 8)
			.frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
			// The row's click is this part's, the switch's area none of it: a click there only switches.
			.contentShape(Rectangle())
			.onTapGesture { if opens { open() } }
			.accessibilityElement(children: .ignore)
			.accessibilityLabel(Text(verbatim: name))
			.accessibilityValue(Text(verbatim: value))
			.accessibilityAddTraits(.isButton)
			.help(Text(verbatim: value))
			.disabled(!opens)
			if let start {
				PiSwitch(id: id, name: name, state: pi?.state ?? .unknown, start: start, localPis: localPis)
					.padding(.trailing, Self.titleInset)
			}
		}
		.frame(maxWidth: .infinity, minHeight: Self.height, maxHeight: Self.height)
		.background {
			if opens, highlight.pi == id {
				RoundedRectangle(cornerRadius: 10, style: .continuous).fill(Self.highlightFill)
			}
		}
		.padding(.horizontal, Self.highlightInset)
	}

	/// A row's height, whatever it says: the Wi-Fi menu's network rows' (measured on macOS 27: 32 pt apart).
	static let height: CGFloat = 32
	/// The highlight's inset from the menu's edges: a standard item's (measured: 5 pt).
	private static let highlightInset: CGFloat = 5
	/// The title's inset from the highlight's edge: a standard item's title starts 16 pt from the menu's edge
	/// (measured on macOS 27 against Quit and the section headers; AppKit says it nowhere).
	private static let titleInset: CGFloat = 11
	/// The highlight's fill, under the label colour: the system fill nearest the Wi-Fi menu's (measured on macOS 27:
	/// Wi-Fi's darkens white by 6 % in light mode and lightens by 12 % in dark mode; this one is 8 % in both).
	private static let highlightFill = Color(nsColor: .secondarySystemFill)
	/// The text of a row that does not open: AppKit's of a disabled item (compared on screen on macOS 27 with a
	/// disabled item's title: the same in light mode, within 4 % in dark mode, nearer than `tertiaryLabelColor`).
	private static let disabledText = Color(nsColor: .disabledControlTextColor)

	/// The line of a Pi the app cannot show, which says why its row is disabled: such a Pi runs (Radius knows its page
	/// only while it is online).
	private static let cannotShow = LocalizedStringResource("This app can't show this Pi.", bundle: #bundle)

	/// Whether the row opens its Pi, `switched` whether it has a switch: a Pi the app can show, but for a stopped Pi
	/// with no switch, the Radius account's while it is offline, which opens nowhere (its row disabled).
	static func opens(_ pi: Pi, switched: Bool) -> Bool {
		pi.showable && (switched || pi.state != .stopped)
	}

	/// What VoiceOver and the row's help say of the Pi's state, `start` the state of the app's start of a Pi of This
	/// Mac, `switched` whether the row has a switch: a start or stop under way while it runs (the switch shows where it
	/// goes, disabled), else the state's words; a stopped Pi with no switch (the Radius account's) offline, as Radius
	/// says it.
	static func value(_ state: Pi.State, start: LocalPiState?, switched: Bool) -> String {
		switch start {
		case .stopping: return String(localized: "Stopping", bundle: .module)
		case .checking, .copying, .warming, .starting: return Pi.State.starting.words
		case .idle, .attached, .outdated, .started, .failed, .unavailable, .stopped, nil: break
		}
		guard !switched, state == .stopped else { return state.words }
		return String(localized: "Offline", bundle: .module)
	}
}

/// A Pi of This Mac's switch: on while something runs it, or while the app starts it.
struct PiSwitch: View {
	let id: Pi.ID
	/// The Pi's name, as its row shows it.
	let name: String
	/// The Pi's state, as the directory last saw it.
	let state: Pi.State
	/// The app's start of the Pi.
	let start: LocalPi
	let localPis: LocalPis

	var body: some View {
		let isOn = Binding(
			get: { Self.isOn(state, start.state) },
			set: { $0 ? localPis.switchOn(id) : localPis.switchOff(id) })
		Toggle(isOn: isOn) {
			Text(verbatim: name)
		}
		.toggleStyle(.switch)
		.controlSize(.mini)
		.labelsHidden()
		// VoiceOver's switch: a switch with its label hidden is a "toggle button" to accessibility, one with its label
		// shown a switch (measured on macOS 27: `AXToggle`, `AXSwitch`).
		.accessibilityRepresentation {
			Toggle(isOn: isOn) {
				Text(verbatim: name).accessibilityHidden(true)
			}
			.toggleStyle(.switch)
			.accessibilityLabel(Text(verbatim: name))
		}
		.disabled(!start.canStart || start.state.isBusy)
		.help(Self.help(id, on: Self.isOn(state, start.state), canStart: start.canStart).map { Text(verbatim: $0) })
	}

	/// Whether the switch shows the Pi on: where the app's start or stop goes while it runs, else whether something
	/// runs the Pi.
	static func isOn(_ state: Pi.State, _ start: LocalPiState) -> Bool {
		switch start {
		case .checking, .copying, .warming, .starting: true
		case .stopping: false
		case .idle, .attached, .outdated, .started, .failed, .unavailable, .stopped: state.isOn
		}
	}

	/// The switch's help in a build that starts no Pi: the command that switches it in Terminal, `pi-roam [--pi
	/// <name>]` to start it, with `stop` to stop it; none where the app starts it.
	static func help(_ id: Pi.ID, on: Bool, canStart: Bool) -> String? {
		guard !canStart, let command = id.command else { return nil }
		return on ? "\(command) stop" : command
	}
}

extension View {
	/// The view's help, if any.
	@ViewBuilder fileprivate func help(_ text: Text?) -> some View {
		if let text { help(text) } else { self }
	}
}
