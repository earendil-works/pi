// The key of a Pi's data store (PiDataStore.swift): a directory's store has the id its path gives, pinned; the same
// directory gives the same store in every run, also reached through a link; a directory not made yet the same with or
// without a trailing slash, and the same once made; another directory gives another store, also the one a `..` after a
// link would lead to by its spelling.

import Foundation
import Testing

@testable import PiKit

@Suite struct PiDataStoreTests {
	private let files = FileManager.default

	/// The identifier of the store of the Pi in `dataDirectory`, resolved as the window model does.
	private func storeID(_ dataDirectory: URL) -> UUID {
		piDataStoreID(for: piDataDirectory(dataDirectory))
	}

	/// A new directory without links on its path (the temporary directory's `/var` is one), removed by the
	/// end of `body`.
	private func inTemporaryDirectory(_ body: (URL) throws -> Void) throws {
		let made = files.temporaryDirectory.appending(path: "p4-store-\(UUID())", directoryHint: .isDirectory)
		try files.createDirectory(at: made, withIntermediateDirectories: false)
		defer { try? files.removeItem(at: made) }
		try body(piDataDirectory(made))
	}

	/// The store's id is a storage contract: another derivation would drop every person's sign-in and local storage.
	///
	/// The value is the first 16 bytes of SHA-256 of `p4:/Users/x/.pi/p4/default`, computed apart from the app
	/// (`printf %s 'p4:/Users/x/.pi/p4/default' | shasum -a 256`), as the Windows app pins its profile's name
	/// (`apps/p4-windows/Pi.Core.Tests/PiProfileTests.cs`) and p2-mac derives its own (`dataStoreID`).
	@Test func `A directory's store has the id its path gives, in every version of the app`() {
		let directory = URL(filePath: "/Users/x/.pi/p4/default", directoryHint: .isDirectory)
		#expect(piDataStoreID(for: directory) == UUID(uuidString: "7DA7AD50-BDD8-25BE-244D-99F8DBDFD068"))
	}

	@Test func aDirectoryHasTheSameStoreThroughALinkAndAnotherDirectoryAnother() throws {
		try inTemporaryDirectory { parent in
			let directory = parent.appending(path: "pi", directoryHint: .isDirectory)
			let link = parent.appending(path: "link", directoryHint: .isDirectory)
			try files.createDirectory(at: directory, withIntermediateDirectories: false)
			try files.createSymbolicLink(at: link, withDestinationURL: directory)
			#expect(storeID(link) == storeID(directory))
			#expect(storeID(parent.appending(path: "other")) != storeID(directory))
		}
	}

	@Test func aDirectoryNotMadeYetKeepsItsStoreOnceMade() throws {
		try inTemporaryDirectory { parent in
			let later = parent.appending(path: "later", directoryHint: .isDirectory)
			let path = later.path(percentEncoded: false)
			let before = storeID(later)
			#expect(storeID(URL(filePath: String(path.dropLast()))) == before, "without the slash")
			#expect(storeID(URL(filePath: path + "/")) == before, "with two")
			try files.createDirectory(at: later, withIntermediateDirectories: false)
			#expect(storeID(later) == before)
		}
	}

	@Test func aDotDotAfterALinkIsNotTakenByItsSpelling() throws {
		try inTemporaryDirectory { parent in
			// `deep` leads to `pi/sub`, so `deep/../beside` is `pi/beside` (not made), not `beside` (made).
			let sub = parent.appending(path: "pi/sub", directoryHint: .isDirectory)
			try files.createDirectory(at: sub, withIntermediateDirectories: true)
			try files.createSymbolicLink(at: parent.appending(path: "deep"), withDestinationURL: sub)
			let beside = parent.appending(path: "beside", directoryHint: .isDirectory)
			try files.createDirectory(at: beside, withIntermediateDirectories: false)
			let throughLink = URL(filePath: parent.path(percentEncoded: false) + "deep/../beside")
			#expect(storeID(throughLink) != storeID(beside))
		}
	}
}
