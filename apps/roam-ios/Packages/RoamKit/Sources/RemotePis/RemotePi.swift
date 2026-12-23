import Foundation

/// A remote Pi's identity across launches.
///
/// State restoration stores it with the window.
public enum RemotePiID: Hashable, Codable, Sendable {
	/// A Pi of a Radius account, with a data store for each account and the Pi's id at Radius (`server`).
	case radius(store: UUID, organization: String, server: String)
	/// A Pi added by a link, with an id that the app made.
	case linked(UUID)

	/// The identifier of the website data store of the Pi's first sign-in.
	///
	/// A later sign-in at a linked Pi has its own store (`RemoteConnection.dataStoreID`).
	public var dataStoreID: UUID {
		switch self {
		case .radius(let store, _, _): store
		case .linked(let id): id
		}
	}

	/// The id in deep links and in the share sheet.
	///
	/// It is the server id at Radius, or a linked Pi's own id in lowercase.
	public var deepLinkID: String {
		switch self {
		case .radius(_, _, let server): server
		case .linked(let id): id.uuidString.lowercased()
		}
	}
}

/// A remote Pi, as last seen.
public struct RemotePi: Identifiable, Hashable, Sendable {
	/// The state that the app last saw.
	public enum State: String, Hashable, Codable, Sendable {
		/// The Pi answers, or Radius has it connected.
		case online
		/// Radius does not have it connected.
		case offline
		/// A linked Pi did not answer.
		case notAnswering
		/// The Pi refuses the stored sign-in and needs a new link.
		case signedOut
		/// The app did not ask yet, or could not.
		case unknown
	}

	/// Its identity.
	public let id: RemotePiID
	/// Its name, as the app shows it.
	public let name: String
	/// The state that the app last saw.
	public let state: State
	/// Whether the app can show its page.
	///
	/// This is false for an online Pi without the host bridge.
	public let showable: Bool
	/// Whether another person shares it with the account.
	public let shared: Bool
	/// The name of its organization, for a Pi shared through Radius.
	public let organizationName: String?
	/// Its address, for a Pi added by a link.
	public let address: String?
	/// The sign-in that replaced the first one, for a Pi added by a link.
	///
	/// Each later sign-in gets a new id, because it may be another person at the same Pi.
	public let signIn: UUID?

	/// A Pi with these values.
	public init(
		id: RemotePiID, name: String, state: State, showable: Bool = true, shared: Bool = false,
		organizationName: String? = nil, address: String? = nil, signIn: UUID? = nil
	) {
		self.id = id
		self.name = name
		self.state = state
		self.showable = showable
		self.shared = shared
		self.organizationName = organizationName
		self.address = address
		self.signIn = signIn
	}
}

extension RemotePi.State {
	/// The state in words, for the lists and VoiceOver.
	public var words: String {
		switch self {
		case .online: String(localized: "Online", bundle: .module)
		case .offline: String(localized: "Offline", bundle: .module)
		case .notAnswering: String(localized: "Not answering", bundle: .module)
		case .signedOut: String(localized: "Needs a new link", bundle: .module)
		case .unknown: String(localized: "Not checked yet", bundle: .module)
		}
	}
}

/// A section of the lists of Pis.
public struct RemotePiSection: Identifiable, Hashable, Sendable {
	/// Which section it is.
	public enum Kind: Hashable, Sendable {
		/// The Pis of the account's own organization.
		case account
		/// The Pis that others share with the account.
		case shared
		case linked
	}

	/// What a list says beside the section's Pis.
	public enum Status: Hashable, Sendable {
		case ready
		/// The first listing runs.
		case loading
		/// The last listing failed, and the Pis are from the one before.
		case failed(RemoteFailure)
	}

	/// Which section it is.
	public let kind: Kind
	/// Its title.
	public let title: String
	/// Its Pis.
	public let pis: [RemotePi]
	/// What a list says beside the section's Pis.
	public let status: Status

	/// Its identity: one section per kind.
	public var id: Kind { kind }
}
