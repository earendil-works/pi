// The content of every menu of Pis (ERNDL-1693, decision D3): the switcher's (PiSwitcher.swift), File › New Window for
// Pi (PiCommands.swift) and the Dock's (PiAppDelegate.swift, through `NSHostingMenu`). One SwiftUI view: a section per
// source, in the directory's order, titled as the source, with a line while it has no answer yet or its last refresh
// failed (its Pis then the ones it had), and each Pi by its state dot and name. SwiftUI keeps the menu AppKit draws in
// step with the directory, also while it is open (the menu spike): when it opens, the directory refreshes by itself
// (any menu's tracking, PiDirectory.swift), and an answer that comes meanwhile shows in place.
//
// A pick either sets the window's Pi, through an inline picker that checks the window's Pi (the switcher), or opens a
// Pi in a window (File, the Dock). ⌥ held as an item is picked opens a new window instead: read from the pick's own
// event (`NSApp.currentEvent`), as an item's action runs once the menu closed, when the keys may be released already
// (the menu spike: `NSEvent.modifierFlags` missed a quick ⌥ every time). No alternate items: the item stays as it is
// while ⌥ is held (decision A1).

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

	var body: some View {
		ForEach(directory.sources, id: \.identity) { source in
			Section(source.title) {
				switch source.listing {
				case .loading: Text("Looking for Pis…", bundle: .module)
				case .failed: Text("Couldn't list the Pis.", bundle: .module)
				case .loaded: EmptyView()
				}
				let pis = source.listing.pis
				switch pick {
				case .window(let selection):
					Picker(source.title, selection: selection) {
						ForEach(pis) { pi in PiMenuLabel(pi: pi).tag(pi.id) }
					}
					.pickerStyle(.inline)
					.labelsHidden()
				case .open(let open, let placement):
					ForEach(pis) { pi in
						Button {
							open?(pi.id, Self.placement(placement, for: NSApp.currentEvent))
						} label: {
							PiMenuLabel(pi: pi)
						}
					}
				}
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

/// A Pi in a menu: its state dot and its name.
private struct PiMenuLabel: View {
	let pi: Pi

	var body: some View {
		Label {
			Text(verbatim: pi.name)
		} icon: {
			PiStateDot(state: pi.state)
		}
	}
}
