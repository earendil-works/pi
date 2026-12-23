import Foundation
import PiCore
import RemotePis
import RoamShell

struct RemoteAccess: PiAccess {
	let id: RemotePiID
	let pis: RemotePis
	let dataStoreID: UUID

	init(id: RemotePiID, pis: RemotePis) {
		self.id = id
		self.pis = pis
		dataStoreID = pis.connection(to: id).dataStoreID
	}

	private var connection: RemoteConnection { pis.connection(to: id) }

	/// The connection, only while the app still has the sign-in that the page was opened with.
	///
	/// A new link may have signed in another person, whose token this page must not get.
	private func current() throws -> RemoteConnection {
		let connection = connection
		guard connection.dataStoreID == dataStoreID else { throw RemoteFailure.needsNewLink }
		return connection
	}

	func origin() async throws -> URL { try await current().origin() }

	func signIn(on origin: URL) async throws -> PiSignIn {
		switch try await current().signIn(on: origin) {
		case .link(let link): .link(link)
		case .token(let token): .token(token)
		}
	}

	func keepUp() async { await connection.keepUp() }

	func loss(at url: URL, from origin: URL) -> PiAccessLoss? {
		connection.loss(at: url, from: origin).map { PiAccessLoss(route: $0.route) }
	}

	func explain(_ error: any Error) -> PiTrouble {
		let failure = error is PiSignInRefused ? .needsNewLink : error as? RemoteFailure
		guard let failure else {
			return PiTrouble(
				title: String(localized: "No answer"),
				message: String(localized: "Check that the Pi is running and that you're online."))
		}
		let remedy: PiTrouble.Remedy =
			switch failure.remedy {
			case .signIn: .signIn
			case .newLink: .newLink
			case .retry, .none: .none
			}
		return PiTrouble(title: failure.title, message: failure.message, remedy: remedy)
	}
}
