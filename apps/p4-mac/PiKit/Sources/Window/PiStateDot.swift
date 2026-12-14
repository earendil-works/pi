// A Pi's state as the switcher and the menus of Pis show it beside its name (ERNDL-1693, part A): a dot, filled while
// it runs, half while it starts, hollow while stopped, a warning while it does not answer, dashed while unknown; the
// directory's state, not the window's. A palette symbol image, so the menus AppKit draws from SwiftUI keep its colour,
// with the state's words for accessibility.

import AppKit
import SwiftUI

extension Pi.State {
	/// The dot's symbol.
	private var symbol: String {
		switch self {
		case .running: "circle.fill"
		case .starting: "circle.lefthalf.filled"
		case .stopped: "circle"
		case .notAnswering: "exclamationmark.triangle.fill"
		case .unknown: "circle.dashed"
		}
	}

	/// The dot's colour.
	private var color: NSColor {
		switch self {
		case .running: .systemGreen
		case .starting: .systemYellow
		case .notAnswering: .systemOrange
		case .stopped, .unknown: .secondaryLabelColor
		}
	}

	/// The state in words, as accessibility says the dot.
	var words: String {
		switch self {
		case .running: String(localized: "Running", bundle: .module)
		case .starting: String(localized: "Starting", bundle: .module)
		case .stopped: String(localized: "Stopped", bundle: .module)
		case .notAnswering: String(localized: "Not answering", bundle: .module)
		case .unknown: String(localized: "Unknown", bundle: .module)
		}
	}

	/// The dot as a menu item's image: small, in its colour, described in words.
	var dot: NSImage {
		let configuration = NSImage.SymbolConfiguration(pointSize: 9, weight: .regular)
			.applying(NSImage.SymbolConfiguration(paletteColors: [color]))
		let image = NSImage(systemSymbolName: symbol, accessibilityDescription: words)
		return image?.withSymbolConfiguration(configuration) ?? NSImage()
	}

	/// The dot in SwiftUI.
	var dotImage: Image { Image(nsImage: dot) }
}

/// A Pi's state dot, in SwiftUI.
struct PiStateDot: View {
	let state: Pi.State

	var body: some View {
		state.dotImage
			.accessibilityLabel(Text(verbatim: state.words))
	}
}
