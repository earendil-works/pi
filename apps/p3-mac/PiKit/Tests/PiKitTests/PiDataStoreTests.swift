// The key of a Pi's data store (PiDataStore.swift): the same directory gives the same store in every run, also reached
// through a link; a directory not made yet the same with or without a trailing slash, and the same once made; another
// directory gives another store, also the one a `..` after a link would lead to by its spelling.
import Foundation
import Testing
@testable import PiKit

@Suite struct PiDataStoreTests {
	private let files = FileManager.default

	/// A new directory without links on its path (the temporary directory's `/var` is one), removed by `body`'s end.
	private func inTemporaryDirectory(_ body: (URL) throws -> Void) throws {
		let made = files.temporaryDirectory.appending(path: "p3-store-\(UUID())", directoryHint: .isDirectory)
		try files.createDirectory(at: made, withIntermediateDirectories: false)
		defer { try? files.removeItem(at: made) }
		try body(piDataDirectory(made))
	}

	@Test func aDirectoryHasTheSameStoreThroughALinkAndAnotherDirectoryAnother() throws {
		try inTemporaryDirectory { parent in
			let directory = parent.appending(path: "pi", directoryHint: .isDirectory)
			let link = parent.appending(path: "link", directoryHint: .isDirectory)
			try files.createDirectory(at: directory, withIntermediateDirectories: false)
			try files.createSymbolicLink(at: link, withDestinationURL: directory)
			#expect(piDataStoreID(for: link) == piDataStoreID(for: directory))
			#expect(piDataStoreID(for: parent.appending(path: "other")) != piDataStoreID(for: directory))
		}
	}

	@Test func aDirectoryNotMadeYetKeepsItsStoreOnceMade() throws {
		try inTemporaryDirectory { parent in
			let later = parent.appending(path: "later", directoryHint: .isDirectory)
			let path = later.path(percentEncoded: false)
			let before = piDataStoreID(for: later)
			#expect(piDataStoreID(for: URL(filePath: String(path.dropLast()))) == before, "without the slash")
			#expect(piDataStoreID(for: URL(filePath: path + "/")) == before, "with two")
			try files.createDirectory(at: later, withIntermediateDirectories: false)
			#expect(piDataStoreID(for: later) == before)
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
			#expect(piDataStoreID(for: throughLink) != piDataStoreID(for: beside))
		}
	}
}
