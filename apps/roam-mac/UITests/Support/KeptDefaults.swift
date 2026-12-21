// The dev app's user defaults that its runs under test write, kept as they were and put back afterwards: a person's own
// dev build shares the dev app's bundle id, so its user defaults (README, "Test"). The menu bar item writes
// `showsMenuBarItem` as the person removes it, and AppKit its place and visibility (`NSStatusItem … Pi`, its autosave
// name; the visibility's key as macOS 27 writes it: `NSStatusItem VisibleCC <name>`, seen in the dev app's domain); the
// question whether to keep the Pi servers running writes `askToKeepPiRunning` and `keepPiServersRunning` once answered
// with its checkbox; a Pi's switch writes `pisSwitchedOn`.

import Foundation

/// Some of the dev app's user defaults, as they were when made.
struct KeptDefaults {
	/// The dev app's bundle id, whose user defaults these are.
	static let domain = "com.earendil.pi-roam.dev"

	private let values: [(key: String, value: Any?)]

	/// The values of `keys` now.
	init(
		_ keys: [String] = [
			"showsMenuBarItem", "NSStatusItem VisibleCC Pi", "NSStatusItem Preferred Position Pi",
			"askToKeepPiRunning", "keepPiServersRunning", "pisSwitchedOn",
		]
	) {
		CFPreferencesAppSynchronize(Self.domain as CFString)
		values = keys.map { ($0, CFPreferencesCopyAppValue($0 as CFString, Self.domain as CFString)) }
	}

	/// Puts each value back: set again, or removed where there was none.
	func putBack() {
		for (key, value) in values {
			CFPreferencesSetAppValue(key as CFString, value as CFPropertyList?, Self.domain as CFString)
		}
		CFPreferencesAppSynchronize(Self.domain as CFString)
	}

	/// The value of `key` now.
	static func value(_ key: String) -> Any? {
		CFPreferencesAppSynchronize(domain as CFString)
		return CFPreferencesCopyAppValue(key as CFString, domain as CFString)
	}
}
