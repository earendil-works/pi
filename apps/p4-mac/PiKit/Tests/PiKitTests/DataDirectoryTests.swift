// Where the app looks for a Pi (PiWindowModel.swift's `dataDirectory`): the Pis' data directories lie where the shared
// fixture of every Pi tool's paths puts them on macOS (`packages/env/docs/platform-paths.json`), also when it
// sets the `XDG_*` variables, which macOS reads none of; the app shows the one named `default` under the home folder it
// sees. Nothing here reads or makes the Mac's own folders.
import Foundation
import Testing
@testable import PiKit

/// The shared fixture: `packages/env/docs/platform-paths.json` in this checkout.
private let platformPaths = URL(filePath: #filePath)
	.deletingLastPathComponent()  // PiKitTests
	.deletingLastPathComponent()  // Tests
	.deletingLastPathComponent()  // PiKit
	.deletingLastPathComponent()  // p4-mac
	.appending(path: "../../packages/env/docs/platform-paths.json", directoryHint: .notDirectory)
	.standardizedFileURL

/// The fixture's cases, as far as the app reads them.
private struct PlatformPaths: Decodable {
	struct Case: Decodable {
		struct Expect: Decodable {
			struct Pi: Decodable { let data: String }
			let pis: String
			let pi: Pi
		}
		let name: String
		let platform: String
		let home: String
		let pi: String
		let expect: Expect
	}
	let cases: [Case]
}

@Suite @MainActor struct DataDirectoryTests {
	@Test func thePisLieWhereTheSharedFixtureSaysForMacOS() throws {
		let fixture = try JSONDecoder().decode(PlatformPaths.self, from: Data(contentsOf: platformPaths))
		let macOS = fixture.cases.filter { $0.platform == "darwin" }
		#expect(!macOS.isEmpty)
		for example in macOS {
			let pis = PiWindowModel.pisFolder(home: URL(filePath: example.home, directoryHint: .isDirectory))
			#expect(pis == URL(filePath: example.expect.pis, directoryHint: .isDirectory), "\(example.name)")
			#expect(
				pis.appending(path: example.pi, directoryHint: .isDirectory)
					== URL(filePath: example.expect.pi.data, directoryHint: .isDirectory),
				"\(example.name)")
		}
	}

	/// Without the user default `PiDataDirectory`, as the app runs unless a person set it.
	@Test func theAppShowsTheDefaultPiUnderTheHomeFolderItSees() {
		#expect(UserDefaults.standard.string(forKey: "PiDataDirectory") == nil, "a person set PiDataDirectory for xctest")
		let expected = URL.homeDirectory.appending(path: "Library/Application Support/Pi/Pis/default", directoryHint: .isDirectory)
		#expect(PiWindowModel.dataDirectory == expected)
	}
}
