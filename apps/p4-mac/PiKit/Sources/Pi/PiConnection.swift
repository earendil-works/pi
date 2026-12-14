// How a window reaches a Pi and signs in to it (ERNDL-1693, structure v2): one connection per kind of route, the shape
// of the Windows app's `IPiChannel`. The window's table (WindowState.swift, shared with the Windows app) asks only
// these two things: the origin of the Pi's page (`ask`), and a fresh one-time link that signs its data store in as the
// owner (`redeem`). A Pi on this Mac is reached through its command channel (CommandChannel.swift); Pis reached over
// HTTP or through a relay come as other connections.

import Foundation

/// How a window reaches a Pi and signs in to it.
protocol PiConnection {
	/// Asks whether the Pi runs, and gives the origin of its page.
	func origin() async throws -> URL
	/// A fresh one-time link of the Pi at `origin` (as `origin()` gave it) that signs its page in as the owner.
	func signInLink(for origin: URL) async throws -> URL
}

extension CommandChannel: PiConnection {
	/// The owner link of the Pi at `origin` (`ownerLink(for:)`).
	func signInLink(for origin: URL) async throws -> URL {
		try await ownerLink(for: origin)
	}
}

extension Pi.Route {
	/// The connection that reaches the Pi this way, and the identifier of the Pi's website data store
	/// (PiDataStore.swift), made once for both: a data directory's link moved meanwhile cannot sign another Pi in.
	func connection() -> (connection: any PiConnection, dataStoreID: UUID) {
		switch self {
		case .socket(let dataDirectory):
			let directory = piDataDirectory(dataDirectory)
			return (CommandChannel(dataDirectory: directory), piDataStoreID(for: directory))
		}
	}
}
