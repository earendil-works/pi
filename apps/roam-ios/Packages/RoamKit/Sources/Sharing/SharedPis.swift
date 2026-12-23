import CryptoKit
import Foundation

/// The Pi and the sign-in that a share is for.
///
/// Another person's sign-in at the same Pi is another address, so nothing shared before reaches them.
public struct ShareAddress: Hashable, Sendable {
	/// The app's id of the Pi (`SharedPi.id`).
	public let pi: String
	/// A hash or a random id, which says nothing about the person.
	let signIn: String?
}

/// A Pi as the share extension sees it, without an address or a credential.
public struct SharedPi: Codable, Hashable, Sendable, Identifiable {
	/// The id in the app's deep links, made of letters, digits, `.`, `_`, and `-`.
	public let id: String
	/// Its name, as the switcher shows it.
	public let name: String
	let inbox: String?

	/// A Pi added by a link.
	///
	/// `signIn` is the sign-in that replaced its first one, if any.
	public init(id: String, name: String, signIn: UUID? = nil) {
		self.id = id
		self.name = name
		inbox = signIn?.uuidString
	}

	/// A Pi of a Radius account.
	public init(id: String, name: String, account: (store: UUID, organization: String, principal: String)) {
		self.id = id
		self.name = name
		// The app group holds neither the person's identity nor the gateway.
		let key = "\(account.store)/\(account.organization.utf8.count):\(account.organization)/\(account.principal)"
		inbox = Data(SHA256.hash(data: Data(key.utf8))).base64EncodedString()
	}

	/// The Pi and the sign-in that a share for this Pi is for.
	public var address: ShareAddress { ShareAddress(pi: id, signIn: inbox) }
}

/// The list of Pis in the app group.
public enum SharedPis {
	private struct File: Codable {
		var pis: [SharedPi]
		var selected: String?
	}

	private static let name = "pis.json"

	/// Writes the app's Pis, and the one that it shows.
	public static func save(_ pis: [SharedPi], selected: String?) {
		AppGroup.write(File(pis: pis, selected: selected), to: name)
	}

	/// The app's Pis, starting with the one that it shows.
	public static func load() -> [SharedPi] {
		guard let file = AppGroup.read(File.self, from: name) else { return [] }
		return file.pis.filter { $0.id == file.selected } + file.pis.filter { $0.id != file.selected }
	}
}
