// A Pi's state as the switcher and the menus of Pis show it beside its name: a solid dot, told by its colour: green
// while it runs, also while it starts, grey while it is stopped or its state is unknown, amber while it does not
// answer. The directory's state, not the window's. In the switcher's label a starting Pi's dot pulses (its opacity),
// unless Reduce Motion is on; a menu's item cannot animate, so there it stays green. A palette symbol image, so the
// menus AppKit draws from SwiftUI keep its colour, with the state's words for accessibility: they tell a starting Pi
// from a running one where the colours alone do not.

import AppKit
import SwiftUI

extension Pi.State {
	/// The dot's symbol: one for every state, told by its colour.
	static let symbol = "circle.fill"

	/// The dot's colour.
	var color: NSColor {
		switch self {
		case .running, .starting: .systemGreen
		// The system's amber.
		case .notAnswering: .systemOrange
		case .stopped, .unknown: .systemGray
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

	/// The dot as an image: small, in its colour, described in words.
	var dot: NSImage {
		let configuration = NSImage.SymbolConfiguration(pointSize: 9, weight: .regular)
			.applying(NSImage.SymbolConfiguration(paletteColors: [color]))
		let image = NSImage(systemSymbolName: Self.symbol, accessibilityDescription: words)
		return image?.withSymbolConfiguration(configuration) ?? NSImage()
	}
}

/// A Pi's state dot, in SwiftUI; pulsing while the Pi starts where it may (`pulsing`).
struct PiStateDot: View {
	let state: Pi.State
	/// Whether it may pulse: the switcher's label, not a menu's item.
	var pulsing = false
	@Environment(\.accessibilityReduceMotion) private var reduceMotion
	/// The pulse's dim half.
	@State private var dim = false

	var body: some View {
		let pulses = Self.pulses(state, where: pulsing, reduceMotion: reduceMotion)
		// The animation is scoped to the opacity: an animation over the whole view, started as it appears, also caught
		// the toolbar placing it, and the dot slid into place, for ever.
		Image(nsImage: state.dot)
			.animation(pulses ? .easeInOut(duration: 0.8).repeatForever(autoreverses: true) : .default) { dot in
				dot.opacity(pulses && dim ? 0.35 : 1)
			}
			.onAppear { dim = pulses }
			.onChange(of: pulses) { dim = pulses }
			.accessibilityLabel(Text(verbatim: state.words))
	}

	/// Whether the dot of a Pi in `state` pulses: a starting Pi's, where it may (`allowed`), unless Reduce Motion is
	/// on.
	static func pulses(_ state: Pi.State, where allowed: Bool, reduceMotion: Bool) -> Bool {
		state == .starting && allowed && !reduceMotion
	}
}
