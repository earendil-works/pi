// The content of every menu of Pis: the switcher's (PiSwitcher.swift), File › New Window for Pi (PiCommands.swift) and
// the Dock's (PiAppDelegate.swift, through `NSHostingMenu`). One SwiftUI view: a section per source, in the directory's
// order, titled as the source, with a line while it has no answer yet or its last refresh failed (its Pis then the ones
// it had), and each Pi by its state dot and name. A source of an account that is signed out offers its sign-in instead
// ("Sign In to Radius…": a new window at the place its listing names); one whose account is not offered Pis, or that
// cannot list where it asks (an older default Pi), is left out. The Pis are the directory's of the source (`PiDirectory.pis(of:)`: a Radius Pi This Mac lists is This Mac's). A
// Pi the app cannot show (a p2 Pi of the Radius account) is listed, disabled, with a line saying so. SwiftUI keeps the
// menu AppKit draws in step with the directory, also while it is open: when it opens, the directory refreshes by itself
// (any menu's tracking, PiDirectory.swift), and an answer that comes meanwhile shows in place.
//
// A pick either sets the window's Pi, through toggles that check the window's Pi (the switcher), or opens a Pi in a
// window (File, the Dock). ⌥ held as an item is picked opens a new window instead: read from the pick's own event
// (`NSApp.currentEvent`), as an item's action runs once the menu closed, when the keys may be released already
// (`NSEvent.modifierFlags` misses a quick ⌥). No alternate items: the item stays as it is while ⌥ is held.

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

	let directory: PiDirectory
	let pick: Pick
	/// Opens a Pi in a window, in the switcher (a window's menu): its sign-in's.
	@Environment(\.openPi) private var openPi

	var body: some View {
		ForEach(directory.sources, id: \.identity) { source in
			switch source.listing {
			case .notEnabled, .unavailable: EmptyView()
			case .loading, .loaded, .failed, .signedOut: section(of: source)
			}
		}
	}

	/// The section of `source`: its header, its line, its Pis.
	private func section(of source: any PiSource) -> some View {
		Section(source.title) {
			switch source.listing {
			case .loading: Text("Looking for Pis…", bundle: .module)
			case .failed: Text("Couldn't list the Pis.", bundle: .module)
			case .signedOut(let signIn):
				Button(String(localized: "Sign In to \(source.title)…", bundle: .module)) { opening?(signIn) }
			case .loaded, .notEnabled, .unavailable: EmptyView()
			}
			let pis = directory.pis(of: source)
			switch pick {
			case .window(let selection):
				// Toggles, not an inline picker: a picker is a section of its own, drawn with a line under the
				// source's header.
				ForEach(pis) { pi in
					Toggle(
						isOn: Binding(
							get: { selection.wrappedValue == pi.id }, set: { _ in selection.wrappedValue = pi.id })
					) {
						PiMenuLabel(pi: pi)
					}
					.disabled(!pi.showable)
				}
			case .open(let open, let placement):
				ForEach(pis) { pi in
					Button {
						open?(pi.id, Self.placement(placement, for: NSApp.currentEvent))
					} label: {
						PiMenuLabel(pi: pi)
					}
					.disabled(!pi.showable)
				}
			}
		}
	}

	/// What opens a place in a new window: the pick's, else the window's (the switcher's).
	private var opening: OpenPiAction? {
		switch pick {
		case .open(let open, _): open
		case .window: openPi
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

/// A Pi in a menu: its state dot and its name, with a line under it for a Pi the app cannot show (the item's
/// subtitle: AppKit's, from the second text).
private struct PiMenuLabel: View {
	let pi: Pi

	var body: some View {
		Label {
			Text(verbatim: pi.name)
		} icon: {
			PiStateDot(state: pi.state)
		}
		if !pi.showable { Text("This app can't show this Pi.", bundle: .module) }
	}
}
