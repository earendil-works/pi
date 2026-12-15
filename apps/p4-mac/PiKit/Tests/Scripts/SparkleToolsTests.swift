// scripts/sparkle-tools.sh's pin (scripts/pins/pins.env) and the framework the app embeds
// (scripts/pins/sparkle-files.txt) are the Sparkle version PiKit depends on exactly, so an update that changed one and
// missed another fails here.

import Foundation
import Testing

@Suite struct SparkleToolsTests {
	@Test func `the tools' pin and the embedded framework are the Sparkle PiKit depends on`() throws {
		func read(_ path: String) throws -> String {
			try String(contentsOf: Checkout.appFolder.appending(path: path), encoding: .utf8)
		}
		let exact = try #require(
			read("PiKit/Package.swift").firstMatch(of: /sparkle-project\/Sparkle", exact: "([0-9.]+)"/)?.1)
		// sparkle-tools.sh sources the file: a second assignment would win over the first.
		let pins = try read("scripts/pins/pins.env").matches(of: /(?m)^SPARKLE_VERSION=(.*)$/).map(\.1)
		#expect(pins == [exact])
		#expect(try read("scripts/pins/sparkle-files.txt").firstMatch(of: #/^# Sparkle ([0-9.]+) /#)?.1 == exact)
	}
}
