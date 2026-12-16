// How a window reaches a Pi (PiConnection.swift), against a socket the test holds (HeldSocket): a socket route's
// connection is the command channel of its data directory, by its real path, through which it asks the origin and the
// owner link as its sign-in link; its data store is that real path's, the same through a link.

import Foundation
import Testing

@testable import PiKit

@Suite(.timeLimit(.minutes(1))) struct PiConnectionTests {
	@Test func aSocketRouteAsksTheCommandChannelOfItsDataDirectoryForTheOriginAndTheOwnerLink() async throws {
		let held = try HeldSocket(
			status: #"{"kind":"running","pid":4242,"workers":[],"port":8789,"version":"0.0.1","startedAt":1}"#,
			command: #"{"kind":"answer","value":"http://127.0.0.1:8789/_p4/sign-in/owner/#token"}"#)
		defer { held.close() }
		let (connection, _) = Pi.Route.socket(dataDirectory: held.directory).connection()
		let origin = try await connection.origin()
		#expect(origin == URL(string: "http://127.0.0.1:8789"))
		#expect(
			try await connection.signInLink(for: origin)
				== URL(string: "http://127.0.0.1:8789/_p4/sign-in/owner/#token"))
		#expect(held.requests == [#"{"kind":"status"}"#, #"{"kind":"command","name":"owner-link"}"#])
	}

	@Test func aSocketRoutesDataStoreIsItsDataDirectorysByRealPathTheSameThroughALink() throws {
		let folder = piDataDirectory(try temporaryDirectory())
		defer { try? FileManager.default.removeItem(at: folder) }
		let directory = folder.appending(path: "pi", directoryHint: .isDirectory)
		let link = folder.appending(path: "link", directoryHint: .isDirectory)
		try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: false)
		try FileManager.default.createSymbolicLink(at: link, withDestinationURL: directory)
		let (connection, store) = Pi.Route.socket(dataDirectory: link).connection()
		#expect(store == piDataStoreID(for: directory))
		#expect((connection as? CommandChannel)?.dataDirectory == piDataDirectory(directory))
	}
}
