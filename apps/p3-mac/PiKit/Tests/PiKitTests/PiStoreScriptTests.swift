// The scripts' path to a Pi's data store (scripts/pi-store.sh), which measure.sh removes after a run: the store
// PiDataStore.swift makes for that directory, also reached through a link and with a space in its path; with no hash to
// be had it names nothing and fails (Astra, review round 23: it named the directory of every Pi's store), also with
// output of more than the hash (Astra, review round 24).
import Foundation
import Testing
@testable import PiKit

@Suite struct PiStoreScriptTests {
	/// The script, from this file's place in the checkout.
	private let script = URL(filePath: #filePath)
		.deletingLastPathComponent().appending(path: "../../../scripts/pi-store.sh").standardized

	/// What `pi_store` prints for `directory` and its exit status, with `prelude` run first (after the script is
	/// sourced) and `home` as the home directory.
	private func piStore(_ directory: URL, home: URL, prelude: String = "") throws -> (path: String, status: Int32) {
		let shell = Process()
		shell.executableURL = URL(filePath: "/bin/sh")
		shell.arguments = ["-c", ". \"$0\"; \(prelude) pi_store \"$1\"", script.path, directory.path]
		shell.environment = ["HOME": home.path, "PATH": "/usr/bin:/bin"]
		let output = Pipe()
		shell.standardOutput = output
		try shell.run()
		let printed = output.fileHandleForReading.readDataToEndOfFile()
		shell.waitUntilExit()
		return (String(decoding: printed, as: UTF8.self).trimmingCharacters(in: .newlines), shell.terminationStatus)
	}

	/// A new directory with a space in its name and a link to it, removed by `body`'s end.
	private func directories(_ body: (_ directory: URL, _ link: URL) throws -> Void) throws {
		let files = FileManager.default
		let parent = files.temporaryDirectory.appending(path: "p3-store-script-\(UUID())", directoryHint: .isDirectory)
		let directory = parent.appending(path: "a pi", directoryHint: .isDirectory)
		let link = parent.appending(path: "link", directoryHint: .isDirectory)
		try files.createDirectory(at: directory, withIntermediateDirectories: true)
		try files.createSymbolicLink(at: link, withDestinationURL: directory)
		defer { try? files.removeItem(at: parent) }
		try body(directory, link)
	}

	@Test func itNamesTheStoreTheAppMakesForTheDirectory() throws {
		try directories { directory, link in
			let home = URL(filePath: "/Users/someone", directoryHint: .isDirectory)
			let id = piDataStoreID(for: piDataDirectory(directory)).uuidString.lowercased()
			let expected = "/Users/someone/Library/WebKit/com.earendil.pi.dev/WebsiteDataStore/\(id)"
			for given in [directory, link] {
				let (path, status) = try piStore(given, home: home)
				#expect(status == 0)
				#expect(path == expected)
			}
		}
	}

	@Test(arguments: [
		"shasum() { return 1; };", "shasum() { :; };", "shasum() { echo zz; };",
		// A digest and a line more (Astra, review round 24).
		"shasum() { /usr/bin/shasum \"$@\"; echo extra; };",
	])
	func withNoHashItNamesNothingAndFails(_ hash: String) throws {
		try directories { directory, _ in
			let (path, status) = try piStore(directory, home: URL(filePath: "/Users/someone"), prelude: hash)
			#expect(status != 0)
			#expect(path.isEmpty)
		}
	}
}
