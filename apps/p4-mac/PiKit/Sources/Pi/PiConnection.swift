// How a window reaches a Pi and signs in to it: one connection per kind of route, the shape of the Windows app's
// `IPiChannel`. The window's table (WindowState.swift, shared with the Windows app) asks only these two things: the
// origin of the Pi's page (`ask`), and a fresh one-time link that signs its data store in as the owner (`redeem`). Its
// model (PageModel.swift) asks three more beside the table: how it waits before it asks again for a Pi that did not
// answer (`PiWait`), what keeps the Pi's access up while the page runs, and whether a navigation of the page says the Pi
// was lost. A Pi on this Mac is reached through its command channel (CommandChannel.swift): asked again every second,
// whoever looks, nothing to keep up, never lost by a navigation. A Pi of the Radius account (RadiusSource.swift) is reached through Radius
// (RadiusConnection.swift). Pis reached over HTTP come as other connections.

import Foundation

/// How a window reaches a Pi and signs in to it.
protocol PiConnection {
	/// How the window waits before it asks again for a Pi that did not answer.
	var waiting: PiWait { get }
	/// Asks whether the Pi runs, and gives the origin of its page.
	func origin() async throws -> URL
	/// A fresh one-time link of the Pi at `origin` (as `origin()` gave it) that signs its page in as the owner.
	func signInLink(for origin: URL) async throws -> URL
	/// Keeps the Pi's access up while the page runs, until the task is cancelled.
	func keepUp() async
	/// Whether a navigation of the page on `origin` to `url` says the Pi was lost, and the route it names.
	func loss(at url: URL, from origin: URL) -> PiLoss?
}

/// How a window waits before it asks again for a Pi that did not answer.
enum PiWait: Equatable {
	/// Every `interval`, whether anyone sees the window or not: an ask that costs nothing (a Pi of this Mac's socket).
	case every(Duration)
	/// `first`, then twice as long each time while the Pi stays unreached, up to `cap`, and only while someone can see
	/// the window (the app active, the window not minimized): an ask that costs (a request to Radius). The person turning
	/// to the window (it becoming key, the app active, the window back from the Dock) starts again from `first`, with an
	/// ask at once.
	case backingOff(first: Duration, cap: Duration)
}

/// The Pi lost by a navigation of its page (`PiConnection.loss(at:from:)`): the window signs in again.
struct PiLoss: Equatable {
	/// The route of the Pi's page the navigation names, if any: the window loads it once signed in again.
	let route: String?
}

extension CommandChannel: PiConnection {
	/// A Pi of this Mac answers its socket at once, at no cost: asked again every second.
	var waiting: PiWait { .every(.seconds(1)) }

	/// The owner link of the Pi at `origin` (`ownerLink(for:)`).
	func signInLink(for origin: URL) async throws -> URL {
		try await ownerLink(for: origin)
	}

	/// Nothing to keep up: the owner's sign-in lasts.
	func keepUp() async {}

	/// None: a Pi of this Mac is lost only when it stops answering.
	func loss(at url: URL, from origin: URL) -> PiLoss? {
		nil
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
		case .radius(let gateway, let organization, let server, let shared, let via):
			let storeID = piDataStoreID(gateway: gateway, organization: organization, server: server)
			let channel = CommandChannel(dataDirectory: piDataDirectory(via))
			let connection = RadiusConnection(
				channel: channel, gateway: gateway, organization: organization, server: server, shared: shared,
				cookies: DataStoreCookies(id: storeID))
			return (connection, storeID)
		}
	}
}
