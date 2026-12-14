// The Pi switcher's pick (PiSwitcher.swift): with ⌥ held, by the pick's own event, a new window opens on the Pi, also
// its own; without, the window switches to it, and its own Pi changes nothing. Its toolbar item as a region of the page
// is ChromeTrackerTests'.

import AppKit
import Testing

@testable import PiKit

@Suite(.app) @MainActor struct PiSwitcherTests {
	/// A click's event, with `flags` held.
	private static func click(_ flags: NSEvent.ModifierFlags) -> NSEvent? {
		NSEvent.mouseEvent(
			with: .leftMouseUp, location: .zero, modifierFlags: flags, timestamp: 0, windowNumber: 0, context: nil,
			eventNumber: 0, clickCount: 1, pressure: 0)
	}

	@Test func aPickWithOptionOpensANewWindowOnThePiAlsoItsOwn() {
		let dev = Pi.ID.local(name: "dev")
		#expect(PiSwitcher.pick(dev, in: .defaultPi, with: Self.click(.option)) == .open(dev))
		#expect(PiSwitcher.pick(.defaultPi, in: .defaultPi, with: Self.click(.option)) == .open(.defaultPi))
	}

	@Test func aPickWithoutOptionSwitchesTheWindowItsOwnPiChangesNothing() {
		let dev = Pi.ID.local(name: "dev")
		#expect(PiSwitcher.pick(dev, in: .defaultPi, with: Self.click([])) == .switchTo(dev))
		#expect(PiSwitcher.pick(dev, in: .defaultPi, with: nil) == .switchTo(dev))
		#expect(PiSwitcher.pick(.defaultPi, in: .defaultPi, with: Self.click([])) == nil)
	}
}
