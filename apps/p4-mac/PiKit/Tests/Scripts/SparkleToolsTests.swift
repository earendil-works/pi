// The Sparkle version scripts/sparkle-tools.sh gets the tools of (scripts/sparkle.env) is the one this checkout names
// everywhere: the package PiKit depends on exactly (Package.swift), the framework the app embeds
// (scripts/sparkle-files.txt's header) and the command-line tools CI's publish job runs, so a Sparkle update that
// changed one and missed another fails here. Package.resolved is not read: SwiftPM resolves it against Package.swift
// before any test runs.

import Foundation
import Testing

@Suite struct SparkleToolsTests {
	/// A place other than Package.swift that names the version.
	enum Pin: CaseIterable {
		case embedded
		case tools

		/// The file, in the app's folder.
		var file: String {
			switch self {
			case .embedded: "scripts/sparkle-files.txt"
			case .tools: "scripts/sparkle.env"
			}
		}

		/// The version `text`, the file's, names.
		func version(in text: String) -> Substring? {
			switch self {
			case .embedded: text.firstMatch(of: #/^# Sparkle ([0-9.]+) /#)?.1
			case .tools: text.firstMatch(of: /(?m)^SPARKLE_VERSION=([0-9.]+)$/)?.1
			}
		}
	}

	@Test(arguments: Pin.allCases)
	func `every pin names the Sparkle version PiKit depends on exactly`(_ pin: Pin) throws {
		let package = try String(contentsOf: Self.file("PiKit/Package.swift"), encoding: .utf8)
		let exact = try #require(package.firstMatch(of: /sparkle-project\/Sparkle", exact: "([0-9.]+)"/)?.1)
		let text = try String(contentsOf: Self.file(pin.file), encoding: .utf8)
		#expect(pin.version(in: text) == exact)
	}

	/// The file at `path` in the app's folder.
	private static func file(_ path: String) -> URL {
		Checkout.appFolder.appending(path: path)
	}
}
