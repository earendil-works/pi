// Where the app looks for a Pi (PiWindowModel.swift's `dataDirectory`): the Pis' data directories lie where the shared
// fixture of every Pi tool's paths (`packages/env/docs/platform-paths.json`) puts them on macOS, also when it sets the
// `XDG_*` variables, which macOS reads none of; the app shows the one named `default` under the home folder it sees.
// Nothing here reads or makes the Mac's own folders.
import Foundation
import Testing
@testable import PiKit

/// A case of the fixture, as far as the app reads it.
struct PathsCase: Decodable, Sendable, CustomTestStringConvertible {
	struct Expect: Decodable, Sendable {
		struct Pi: Decodable, Sendable { let data: String }
		let pis: String
		let pi: Pi
	}
	let name: String
	let platform: String
	let home: String
	let pi: String
	let expect: Expect

	var testDescription: String { name }
}

/// The fixture's macOS cases; none is an error, not a test that checks nothing.
private func macOSCases() throws -> [PathsCase] {
	struct Fixture: Decodable { let cases: [PathsCase] }
	let file = URL(filePath: #filePath).deletingLastPathComponent()
		.appending(path: "../../../../../packages/env/docs/platform-paths.json").standardizedFileURL
	let cases = try JSONDecoder().decode(Fixture.self, from: Data(contentsOf: file)).cases.filter { $0.platform == "darwin" }
	guard !cases.isEmpty else { throw NoMacOSCases(file: file) }
	return cases
}

/// The fixture holds no macOS case: found before any test runs, so an error rather than a `#require`.
private struct NoMacOSCases: Error, CustomStringConvertible {
	let file: URL

	var description: String { "\(file.path(percentEncoded: false)) has no darwin cases" }
}

/// A folder's URL from its path.
private func folder(_ path: String) -> URL { URL(filePath: path, directoryHint: .isDirectory) }

@Suite @MainActor struct DataDirectoryTests {
	@Test(arguments: try macOSCases())
	func aPisDataDirectoryLiesWhereTheSharedFixtureSays(_ example: PathsCase) {
		let pis = PiWindowModel.pisFolder(home: folder(example.home))
		#expect(pis == folder(example.expect.pis))
		#expect(pis.appending(path: example.pi, directoryHint: .isDirectory) == folder(example.expect.pi.data))
	}

	/// Without the user default `PiDataDirectory`, as the app runs unless a person set it.
	@Test func theAppShowsTheDefaultPiUnderTheHomeFolderItSees() throws {
		try #require(UserDefaults.standard.string(forKey: "PiDataDirectory") == nil, "a person set PiDataDirectory for xctest")
		#expect(PiWindowModel.dataDirectory == URL.homeDirectory.appending(path: "Library/Application Support/Pi/Pis/default/"))
	}
}
