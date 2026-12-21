// A Pi's state dot (PiStateDot.swift): every state a solid dot, told by its colour (running and starting green, not
// answering the system's amber, stopped and unknown grey); each with its words for accessibility, which a menu's item
// says, so a starting Pi is told from a running one there; a starting Pi's dot pulses only where it may (the
// switcher's label), and not with Reduce Motion on; no other state's.

import AppKit
import SwiftUI
import Testing

@testable import PiKit

@Suite(.app) @MainActor struct PiStateDotTests {
	/// Every state, its colour and its words.
	private static let states: [(state: Pi.State, color: NSColor, words: String)] = [
		(.running, .systemGreen, "Running"), (.starting, .systemGreen, "Starting"),
		(.notAnswering, .systemOrange, "Not answering"), (.stopped, .systemGray, "Stopped"),
		(.unknown, .systemGray, "Unknown"),
	]

	@Test func everyStateIsASolidDotToldByItsColourWithItsWords() {
		#expect(Pi.State.symbol == "circle.fill")
		for (state, color, words) in Self.states {
			#expect(state.color == color, "\(state)")
			#expect(state.words == words, "\(state)")
			#expect(state.dot.accessibilityDescription == words, "\(state)")
		}
	}

	@Test func aStartingPisDotPulsesOnlyWhereItMayAndNotWithReduceMotion() {
		#expect(PiStateDot.pulses(.starting, where: true, reduceMotion: false))
		#expect(!PiStateDot.pulses(.starting, where: true, reduceMotion: true), "Reduce Motion")
		#expect(!PiStateDot.pulses(.starting, where: false, reduceMotion: false), "a menu's item")
		for (state, _, _) in Self.states where state != .starting {
			#expect(!PiStateDot.pulses(state, where: true, reduceMotion: false), "\(state)")
		}
	}
}
