// A Pi as the app knows it (Pi.swift): its identity, the value a window keeps across launches, comes back as it was
// stored, in the stored format a version before wrote (a Radius Pi's added beside it); a Radius Pi is named by its
// server id's first group where no source names it, has no command and is reached through Radius by the default
// Pi; Pi Roam's rule for a Pi's name; where no source says, a Pi is reached in the Pis folder of the app's home folder;
// the command that starts it is `pi-roam` or `pi-roam --pi <name>`, none for a name Pi Roam does not take. The Pis
// folder: the Pis' data directories lie where the shared fixture of every Pi tool's paths
// (`packages/env/docs/platform-paths.json`) puts them on macOS, also when it sets the `XDG_*` variables, which macOS
// reads none of; the default Pi is the one named `default` under the home folder the app sees. Nothing here reads or
// makes the Mac's own folders.

import Foundation
import Testing

@testable import PiKit

@Suite struct PiTests {
	/// A Radius Pi's identity.
	private static let radius = Pi.ID.radius(
		gateway: "https://radius.pi.dev", organization: "org", server: "0b5f2c3e-1a2b-4c3d-8e9f-a0b1c2d3e4f5")

	@Test(arguments: [Pi.ID.defaultPi, .local(name: "dev"), .local(name: "x; rm"), radius])
	func anIdentityComesBackAsItWasStored(_ id: Pi.ID) throws {
		let stored = try JSONEncoder().encode(id)
		#expect(try JSONDecoder().decode(Pi.ID.self, from: stored) == id)
	}

	@Test func theStoredFormatIsTheOneVersionsBeforeWroteARadiusPisBesideIt() throws {
		let decoder = JSONDecoder()
		#expect(try decoder.decode(Pi.ID.self, from: Data(#"{"local":{"name":"dev"}}"#.utf8)) == .local(name: "dev"))
		#expect(
			try decoder.decode(
				Pi.ID.self,
				from: Data(
					(#"{"radius":{"gateway":"https://radius.pi.dev","organization":"org","#
						+ #""server":"0b5f2c3e-1a2b-4c3d-8e9f-a0b1c2d3e4f5"}}"#).utf8)) == Self.radius)
	}

	@Test func aRadiusPiIsNamedByItsServerIdHasNoCommandAndIsReachedThroughRadiusByTheDefaultPi() {
		#expect(Self.radius.name == "0b5f2c3e")
		#expect(Self.radius.command == nil)
		#expect(
			Self.radius.presumedRoute(place: Self.standard)
				== .radius(
					gateway: "https://radius.pi.dev", organization: "org",
					server: "0b5f2c3e-1a2b-4c3d-8e9f-a0b1c2d3e4f5",
					via: URL(filePath: "/Users/x/Library/Application Support/Pi/pis/default/")))
	}

	@Test func theDefaultPiIsTheOneNamedDefault() {
		#expect(Pi.ID.defaultPi == .local(name: "default"))
		#expect(Pi.ID.local(name: "dev").name == "dev")
	}

	@Test func aNameIsPiRoams() {
		for name in ["default", "dev", "a-1_b", "0", String(repeating: "a", count: 32)] {
			#expect(Pi.isPiName(name), "\(name)")
		}
		for name in ["", "_x", "-x", "Dev", "dév", "x y", "x/y", "x; rm -rf ~", String(repeating: "a", count: 33)] {
			#expect(!Pi.isPiName(name), "\(name)")
		}
	}

	@Test func whereNoSourceSaysAPiIsReachedInThePisFolderOfTheHomeFolder() {
		#expect(
			Pi.ID.local(name: "dev").presumedRoute(place: Self.standard)
				== .socket(dataDirectory: URL(filePath: "/Users/x/Library/Application Support/Pi/pis/dev/")))
		#expect(
			Pi.ID.local(name: "dev").presumedRoute(place: Self.folder)
				== .socket(dataDirectory: URL(filePath: "/Users/x/Library/Application Support/Pi Dev/pis/dev/")))
	}

	/// Pi Roam's own Pis in `/Users/x`, the public app's.
	private static let standard = Pi.Place.of(
		folder: "Pi", home: URL(filePath: "/Users/x", directoryHint: .isDirectory))

	/// The dev app's Pis in `/Users/x`, each in a directory of its own.
	private static let folder = Pi.Place.of(
		folder: "Pi Dev", home: URL(filePath: "/Users/x", directoryHint: .isDirectory))

	@Test func theAppsFolderPiIsPiRoamsOwnPlaceAnotherOneAFolderOfDirectories() {
		#expect(Self.standard == .standard(pis: URL(filePath: "/Users/x/Library/Application Support/Pi/pis/")))
		#expect(Self.folder == .folder(pis: URL(filePath: "/Users/x/Library/Application Support/Pi Dev/pis/")))
		#expect(Pi.place == .standard(pis: Pi.pisFolder(home: .homeDirectory)), "the test runner's bundle names none")
	}

	@Test func piRoamNamesAPiByNameInItsOwnPlaceByItsDirectoryInAFolder() {
		#expect(Self.standard.arguments(naming: "default") == [])
		#expect(Self.standard.arguments(naming: "dev") == ["--pi", "dev"])
		#expect(
			Self.folder.arguments(naming: "default") == [
				"--dir", "/Users/x/Library/Application Support/Pi Dev/pis/default",
			])
		#expect(
			Self.folder.arguments(naming: "dev") == ["--dir", "/Users/x/Library/Application Support/Pi Dev/pis/dev"])
	}

	@Test func inAFolderTheCommandNamesThePisDirectoryQuoted() {
		#expect(
			Pi.ID.local(name: "dev").command(place: Self.folder)
				== "pi-roam --dir '/Users/x/Library/Application Support/Pi Dev/pis/dev'")
		#expect(
			Pi.ID.defaultPi.command(place: Self.folder)
				== "pi-roam --dir '/Users/x/Library/Application Support/Pi Dev/pis/default'")
		let quoted = Pi.Place.of(folder: "Pi's", home: URL(filePath: "/Users/x", directoryHint: .isDirectory))
		#expect(
			Pi.ID.defaultPi.command(place: quoted)
				== #"pi-roam --dir '/Users/x/Library/Application Support/Pi'\''s/pis/default'"#)
		#expect(Self.radius.command(place: Self.folder) == nil)
		#expect(Pi.ID.local(name: "_x").command(place: Self.folder) == nil)
	}

	@Test func theCommandThatStartsItIsPiRoamByName() {
		#expect(Pi.ID.defaultPi.command == "pi-roam")
		#expect(Pi.ID.local(name: "dev").command == "pi-roam --pi dev")
		#expect(Pi.ID.local(name: "a-1_b").command == "pi-roam --pi a-1_b")
		// A name Pi Roam does not take (a restored value) makes no command.
		for name in ["_x", "-x", "x; rm -rf ~", String(repeating: "a", count: 33), ""] {
			#expect(Pi.ID.local(name: name).command == nil, "\(name)")
		}
	}
}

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
	let file = Checkout.root.appending(path: "packages/env/docs/platform-paths.json")
	let cases = try JSONDecoder().decode(Fixture.self, from: Data(contentsOf: file)).cases.filter {
		$0.platform == "darwin"
	}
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

@Suite struct PisFolderTests {
	@Test(arguments: try macOSCases())
	func aPisDataDirectoryLiesWhereTheSharedFixtureSays(_ example: PathsCase) {
		let pis = Pi.pisFolder(home: folder(example.home))
		#expect(pis == folder(example.expect.pis))
		#expect(pis.appending(path: example.pi, directoryHint: .isDirectory) == folder(example.expect.pi.data))
	}

	@Test func theDefaultPiIsUnderTheHomeFolderTheAppSees() {
		#expect(
			Pi.ID.defaultPi.presumedRoute()
				== .socket(
					dataDirectory: URL.homeDirectory.appending(path: "Library/Application Support/Pi/pis/default/")))
	}
}
