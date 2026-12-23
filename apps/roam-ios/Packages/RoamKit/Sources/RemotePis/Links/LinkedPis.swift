import Foundation

struct LinkedPi: Codable, Hashable, Identifiable, Sendable {
	enum Way: String, Codable, Sendable {
		case token
		/// Joined through Radius without an account.
		///
		/// The app has no token, because the page's own data store holds what lets it in.
		case relayed
	}

	let id: UUID
	var origin: URL
	var name: String
	let way: Way
	var signIn: UUID?

	/// One store for each sign-in, so that no page finds what another person's page kept.
	var store: UUID { signIn ?? id }

	var secret: String { "link.\(store.uuidString)" }

	/// A name made of the host.
	///
	/// The share extension gets it, so it must not contain an address.
	static func name(for origin: URL, id: UUID) -> String {
		guard let host = origin.host(percentEncoded: false) else { return "Pi" }
		if Wire.isLoopback(origin) { return String(localized: "Pi on this device", bundle: .module) }
		let label = host.split(separator: ".").first.map(String.init) ?? host
		let isAddress = host.contains(":") || host.allSatisfy { $0.isNumber || $0 == "." }
		if isAddress || !host.contains(".") { return "Pi \(id.uuidString.prefix(6))" }
		return label.prefix(1).uppercased() + label.dropFirst()
	}
}

struct KeptFile<Value: Codable> {
	let url: URL

	func read() -> Value? {
		(try? Data(contentsOf: url)).flatMap { try? JSONDecoder().decode(Value.self, from: $0) }
	}

	func write(_ value: Value?) {
		guard let value else {
			try? FileManager.default.removeItem(at: url)
			return
		}
		try? keep(value)
	}

	func keep(_ value: Value) throws {
		try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
		try JSONEncoder().encode(value).write(to: url, options: .atomic)
	}
}
