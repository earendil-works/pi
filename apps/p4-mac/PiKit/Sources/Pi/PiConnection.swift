// How a window reaches a Pi and signs in to it: one connection per kind of route, the shape of the Windows app's
// `IPiChannel`. The window's table (WindowState.swift, shared with the Windows app) asks only these two things: the
// origin of the Pi's page (`ask`), and a fresh one-time link that signs its data store in as the owner (`redeem`). A Pi
// on this Mac is reached through its command channel (CommandChannel.swift); Pis reached over HTTP come as other
// connections. A Pi of the Radius account (RadiusSource.swift) is listed but not reached yet: its connection never
// gives an origin, so its window waits for it as for a Pi that does not run, asking nothing of anyone, and its cover
// says the app cannot open it yet (WindowCover.swift). Opening it through Radius replaces that connection.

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
		case .radius(let gateway, let organization, let server):
			return (
				UnopenedConnection(),
				piDataStoreID(gateway: gateway, organization: organization, server: server)
			)
		}
	}
}

/// The connection of a Pi the app lists but does not open yet (a Pi of the Radius account): it never gives an origin.
struct UnopenedConnection: PiConnection {
	/// Why it gives nothing.
	struct NotOpened: Error {}

	/// Throws `NotOpened`: the window waits for the Pi.
	func origin() async throws -> URL {
		throw NotOpened()
	}

	/// Throws `NotOpened`: never asked, as no origin was given.
	func signInLink(for origin: URL) async throws -> URL {
		throw NotOpened()
	}
}
