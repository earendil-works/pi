// A key held down on the app as a keyboard sends it: its press, its auto-repeats, its release. XCUIAutomation types a
// key once (`typeKey`) and has no repeats, so the tests post the events as Core Graphics key events, each repeat marked
// as one (`keyboardEventAutorepeat`, which AppKit reads as `NSEvent.isARepeat`), spaced as macOS's fastest key repeat.
// They go into the system's input stream (the HID event tap), as a keyboard's do, to the frontmost app, which must be
// the app under test: a repeat posted to the app's process alone never reaches it (measured), and only the press does.
//
// macOS takes posted events only from a process it trusts with Device Control and Data Access (Accessibility before
// macOS 27): the tests' runner, signed with the developer's own identity so the grant outlives a build
// (Config/UITests.xcconfig, README "Test"); without it, the tests that hold a key are skipped, saying so.

import AppKit
import Carbon.HIToolbox
import XCTest

/// A key and its modifiers, held down on the app under test.
@MainActor
struct HeldKey {
	/// The key's virtual key code (`kVK_ANSI_R`).
	let key: Int
	/// The modifier keys held with it, each its key code and its flag, in the order they are pressed.
	let modifiers: [(key: Int, flag: CGEventFlags)]

	/// Whether this runner may post key events: macOS trusts it with Device Control and Data Access.
	static var canHold: Bool { AXIsProcessTrusted() }

	/// Why a test that holds a key is skipped.
	static let cannotHold =
		"holding a key needs the tests' runner (PiUITests-Runner) in System Settings › Privacy & Security › "
		+ "Device Control and Data Access (Accessibility before macOS 27)"

	/// ⌘R.
	static let commandR = HeldKey(key: kVK_ANSI_R, modifiers: [(kVK_Command, .maskCommand)])
	/// ⌥⌘L.
	static let optionCommandL = HeldKey(
		key: kVK_ANSI_L, modifiers: [(kVK_Option, .maskAlternate), (kVK_Command, .maskCommand)])

	/// Presses the modifiers and the key in the app under test, frontmost, sends `repeats` repeats after the first's
	/// delay, each macOS's fastest key repeat apart, then releases the key and the modifiers: the system's input state
	/// holds no key down after it.
	///
	/// It blocks the runner's main thread meanwhile, as the app is a process of its own: XCTest's waits are
	/// synchronous in a UI test, and none may run from an async one.
	func hold(repeats: Int) throws {
		try Self.appUnderTestIsFrontmost()
		let source = CGEventSource(stateID: .hidSystemState)
		var flags: CGEventFlags = []
		for modifier in modifiers {
			flags.insert(modifier.flag)
			try post(modifier.key, down: true, flags: flags, from: source)
		}
		try post(key, down: true, flags: flags, from: source)
		// The delay before the first repeat, then the time between two: macOS's shortest (the Keyboard settings).
		Thread.sleep(forTimeInterval: 0.25)
		for _ in 0..<repeats {
			try post(key, down: true, repeated: true, flags: flags, from: source)
			Thread.sleep(forTimeInterval: 0.03)
		}
		try post(key, down: false, flags: flags, from: source)
		for modifier in modifiers.reversed() {
			flags.remove(modifier.flag)
			try post(modifier.key, down: false, flags: flags, from: source)
		}
	}

	/// Fails unless the frontmost app is the app under test: the one running from the build beside this runner
	/// (`Pi Roam Dev.app` in the same products folder), not another build or an installed one, which may share its id.
	private static func appUnderTestIsFrontmost() throws {
		let built = Bundle.main.bundleURL.deletingLastPathComponent().appending(path: "Pi Roam Dev.app")
			.standardizedFileURL
		let front = NSWorkspace.shared.frontmostApplication?.bundleURL?.standardizedFileURL
		guard front == built else {
			let elsewhere = front?.path ?? "no app"
			throw NSError(
				domain: "HeldKey", code: 1,
				userInfo: [
					NSLocalizedDescriptionKey: "the app under test is not frontmost: the keys would go to \(elsewhere)"
				])
		}
	}

	/// Posts the press (`down`) or release of the key `key` with `flags`, a repeat if `repeated`, into the system's
	/// input stream.
	private func post(
		_ key: Int, down: Bool, repeated: Bool = false, flags: CGEventFlags, from source: CGEventSource?
	) throws {
		let event = try XCTUnwrap(CGEvent(keyboardEventSource: source, virtualKey: CGKeyCode(key), keyDown: down))
		event.flags = flags
		event.setIntegerValueField(.keyboardEventAutorepeat, value: repeated ? 1 : 0)
		event.post(tap: .cghidEventTap)
	}
}
