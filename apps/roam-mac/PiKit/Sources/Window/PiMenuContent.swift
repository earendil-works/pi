// The content of the SwiftUI menus of Pis: the switcher's (PiSwitcher.swift) and the Dock's (PiAppDelegate.swift,
// through `NSHostingMenu`). One SwiftUI view: a section per source, in the directory's order, titled as the source,
// with a line while it has no answer yet or its last refresh failed (its Pis then the ones it had), and each Pi by its
// name and its state (`PiMenuLabel`): its dot before the name in the switcher; a line under the name while it does not
// run in the Dock's menu, which draws no item's image (measured). The menu bar item's menu is AppKit's, its Pis rows of
// their own (PiMenuRow.swift). A source of an account that is signed out offers its sign-in instead ("Sign In to
// Radius…": in the person's browser, BrowserSignIn.swift, no window of the app's). One whose account is not offered
// Pis, or that cannot list where it asks (an older default Pi), is left out. Which menu it fills is a value of its own
// (`Menu`). The Pis are the directory's of the source (`PiDirectory.pis(of:)`: an own Pi of the account that This
// Mac's Pi registered as is This Mac's); the Pis others share with the account follow its own in a section of their
// own, "Shared with you". A Pi the app cannot show (a p2 Pi of the Radius account) is listed, disabled, with a line
// saying so. SwiftUI keeps the menu AppKit draws in step with the directory, also while it is open: when it opens, the
// directory refreshes by itself (any menu's tracking, PiDirectory.swift), and an answer that comes meanwhile shows in
// place.
//
// A pick either sets the window's Pi, through toggles that check the window's Pi (the switcher), or opens a Pi in a
// window (the Dock). Either way a picked Pi of this Mac that does not run is started (LocalPis.swift, `picked`): its
// window shows the start's progress on its cover. ⌥ held as an item is picked opens a new window instead: read from the
// pick's own event (`NSApp.currentEvent`), as an item's action runs once the menu closed, when the keys may be released
// already (`NSEvent.modifierFlags` misses a quick ⌥). No alternate items: the item stays as it is while ⌥ is held.

import AppKit
import SwiftUI

/// The content of a menu of Pis.
struct PiMenuContent: View {
	/// What a pick does.
	enum Pick {
		/// Sets the window's Pi, checked in the menu.
		case window(Binding<Pi.ID>)
		/// Opens the Pi with `open` in `placement`, else in a new window with ⌥.
		case open(OpenPiAction?, OpenPiAction.Placement)
	}

	/// Which menu it fills.
	enum Menu {
		/// The window's switcher: each Pi's state dot before its name; a signed-out account's section offers its
		/// sign-in.
		case switcher
		/// The Dock's menu: each Pi's state a line under its name (the Dock draws no item's image: measured).
		case dock

		/// How its items show a Pi's state.
		var look: PiMenuLabel.Look {
			switch self {
			case .switcher: .dot
			case .dock: .subtitle
			}
		}
	}

	let directory: PiDirectory
	let pick: Pick
	/// Which menu it fills.
	let menu: Menu

	var body: some View {
		ForEach(directory.sources, id: \.identity) { source in
			switch source.listing {
			case .notEnabled, .unavailable: EmptyView()
			case .loading, .loaded, .failed, .signedOut: section(of: source)
			}
		}
	}

	/// The section of `source`: its header, its line, its own Pis; then the Pis shared with its account, under a
	/// section of their own.
	@ViewBuilder private func section(of source: any PiSource) -> some View {
		let pis = directory.pis(of: source)
		Section(source.title) {
			switch source.listing {
			case .loading: Text("Looking for Pis…", bundle: .module)
			case .failed: Text("Couldn't list the Pis.", bundle: .module)
			case .signedOut(let signIn):
				Button(String(localized: "Sign In to \(source.title)…", bundle: .module)) { BrowserSignIn.app(signIn) }
			case .loaded, .notEnabled, .unavailable: EmptyView()
			}
			items(pis.filter { !$0.shared })
		}
		let shared = pis.filter(\.shared)
		if !shared.isEmpty {
			Section(String(localized: "Shared with you", bundle: .module)) { items(shared) }
		}
	}

	/// An item for each of `pis`.
	@ViewBuilder private func items(_ pis: [Pi]) -> some View {
		switch pick {
		case .window(let selection):
			// Toggles, not an inline picker: a picker is a section of its own, drawn with a line under the source's
			// header.
			ForEach(pis) { pi in
				Toggle(
					isOn: Binding(
						get: { selection.wrappedValue == pi.id },
						set: { _ in
							selection.wrappedValue = pi.id
							directory.localPis?.picked(pi)
						})
				) {
					PiMenuLabel(pi: pi, look: menu.look)
				}
				.disabled(!pi.showable)
			}
		case .open(let open, let placement):
			ForEach(pis) { pi in
				Button {
					open?(pi.id, Self.placement(placement, for: NSApp.currentEvent))
					directory.localPis?.picked(pi)
				} label: {
					PiMenuLabel(pi: pi, look: menu.look)
				}
				.disabled(!pi.showable)
			}
		}
	}

	/// Whether `event`, a pick's own, asks for a new window: ⌥ held.
	static func asksForNewWindow(_ event: NSEvent?) -> Bool {
		event?.modifierFlags.contains(.option) == true
	}

	/// Where a pick made with `event` opens its Pi, in a menu that opens it in `placement`: a new window with ⌥.
	static func placement(_ placement: OpenPiAction.Placement, for event: NSEvent?) -> OpenPiAction.Placement {
		asksForNewWindow(event) ? .newWindow : placement
	}
}

/// A Pi in a menu: its name and its state, in one of two looks, with a line under it for a Pi the app cannot show
/// (the item's subtitle: AppKit's, from the second text).
struct PiMenuLabel: View {
	/// How a menu's item shows a Pi's state.
	enum Look {
		/// Its state dot before its name: the switcher's.
		///
		/// Shown always: from macOS 27 AppKit hides a menu item's image unless the item asks for it
		/// (`NSMenuItem.preferredImageVisibility`), and the dot is the Pi's state, no decoration. SwiftUI asks for it
		/// for a label styled title and icon (measured: `.visible`; `.automatic` without, and no dot drawn).
		case dot
		/// Its name alone, its state a line under it while it does not run, and the state's words as the item's help:
		/// the Dock's, which draws no item's image.
		case subtitle
	}

	let pi: Pi
	let look: Look

	var body: some View {
		switch look {
		case .dot:
			Label {
				Text(verbatim: pi.name)
			} icon: {
				PiStateDot(state: pi.state)
			}
			.labelStyle(.titleAndIcon)
			if !pi.showable { Text("This app can't show this Pi.", bundle: .module) }
		case .subtitle:
			Text(verbatim: pi.name)
				// The item's help (its tooltip, measured), which VoiceOver reads: the state of a running Pi too, which
				// has no line under it. An accessibility label reaches no menu item (measured: its label stays empty).
				.help(Text(verbatim: pi.state.words))
			if let line = Self.line(of: pi) { Text(line) }
		}
	}

	/// The line under a Pi in the subtitle look: why the app cannot show it, else its state while it does not run;
	/// none for a running Pi, nor for one whose state is not known (nothing to say of it).
	///
	/// A Pi the app cannot show runs (Radius knows its page only while it is online): its line is that one.
	static func line(of pi: Pi) -> LocalizedStringResource? {
		guard pi.showable else { return LocalizedStringResource("This app can't show this Pi.", bundle: #bundle) }
		switch pi.state {
		case .running, .unknown: return nil
		// A key of its own: "Starting" is the state's word, which would make the same symbol.
		case .starting:
			return LocalizedStringResource(
				"Starting line", defaultValue: "Starting…", bundle: #bundle,
				comment: "The line under a starting Pi's name in the Dock's menu")
		case .stopped: return LocalizedStringResource("Not running", bundle: #bundle)
		case .notAnswering: return LocalizedStringResource("Not answering", bundle: #bundle)
		}
	}
}
