import Foundation
import PiCore

/// A link that leads to a Pi.
///
/// Anyone can write one, so reading a link asks its host nothing. The app does that only after the person saw the host
/// and agreed (`AddPiView`). The forms are described in `apps/roam/plugins/sign-in` and
/// `apps/roam/docs/radius-sharing.md`.
public enum PiLink: Hashable, Sendable {
	/// What kind of link signs in at the Pi's own address.
	public enum Way: String, Hashable, Codable, Sendable {
		/// A one-time link that a signed-in person made for another device.
		case device
		/// A one-time link that the Pi's command prints for its owner.
		case owner
		case invite
	}

	/// A link that signs in at the Pi's own `origin`, by posting `token` to `path`.
	case signIn(Way, origin: URL, path: String, token: String)
	/// An invite through Radius, `<shell>/j/<handle>/<token>`.
	case radiusInvite(URL)
	/// A page of a Pi at Radius, `<shell>/pi/<organization>/<server>/<route>`.
	case radiusPi(organization: String, server: String, route: String)
	/// Any other address, which opens the Pi added from `origin` but signs no one in.
	case page(origin: URL, route: String)

	/// The first link in `text`, which may contain other words.
	public init(_ text: String, configuration: RemotePisConfiguration) throws(RemoteFailure) {
		guard text.utf8.count <= 16 * 1024 else { throw .notALink }
		let words = text.split(whereSeparator: \.isWhitespace)
		guard let found = words.lazy.compactMap({ Self.address(in: String($0), configuration) }).first
		else { throw .notALink }
		try self.init(found, configuration: configuration)
	}

	/// The link that `url` is.
	public init(_ url: URL, configuration: RemotePisConfiguration) throws(RemoteFailure) {
		if url.scheme?.lowercased() == configuration.scheme.lowercased() {
			// The app's own link wraps a web link, and never another one of its own.
			guard url.host()?.lowercased() == "add",
				let link = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?
					.first(where: { $0.name == "link" })?.value.flatMap(URL.init(string:)),
				link.scheme?.lowercased().hasPrefix("http") == true
			else { throw .notALink }
			try self.init(link, configuration: configuration)
			return
		}
		guard ["http", "https"].contains(url.scheme?.lowercased()), url.user == nil, url.password == nil,
			let serialized = Origin(url)?.serialized, let origin = URL(string: serialized)
		else { throw .notALink }
		if Origin(url) == Origin(configuration.shell), let radius = Self.radius(url) {
			self = radius
			return
		}
		let path = url.path(percentEncoded: true)
		for prefix in PageRoute.ownPrefixes {
			for (way, page) in [(Way.device, "sign-in/link/"), (.owner, "sign-in/owner/"), (.invite, "invite/")] {
				guard path.hasPrefix(prefix + page) else { continue }
				let inPath = path.dropFirst((prefix + page).count)
				let token = url.fragment(percentEncoded: true) ?? (way == .invite ? String(inPath) : "")
				guard Self.isToken(token) else { throw .notALink }
				self = .signIn(way, origin: origin, path: prefix + page, token: token)
				return
			}
		}
		self = .page(origin: origin, route: PageRoute.route(of: url) ?? "/")
	}

	/// The host that the link leads to, with its port.
	public var host: String? {
		switch self {
		case .signIn(_, let origin, _, _), .page(let origin, _): Self.host(of: origin)
		case .radiusInvite(let url): url.host()
		case .radiusPi: nil
		}
	}

	var refusal: RemoteFailure? {
		switch self {
		case .signIn(_, let origin, _, _), .page(let origin, _):
			Wire.isTrusted(origin) ? nil : .notEncrypted(host: Self.host(of: origin))
		case .radiusInvite, .radiusPi: nil
		}
	}

	static func host(of origin: URL) -> String {
		(origin.host() ?? "") + (origin.port.map { ":\($0)" } ?? "")
	}

	private static func address(in word: String, _ configuration: RemotePisConfiguration) -> URL? {
		let word = word.trimmingCharacters(in: CharacterSet(charactersIn: "<>()\"'“”‘’,"))
		let lower = word.lowercased()
		if ["http://", "https://", configuration.scheme.lowercased() + "://"].contains(where: lower.hasPrefix) {
			return URL(string: word)
		}
		guard !word.contains("://"), word.contains("/_pi-roam/") else { return nil }
		return URL(string: "https://" + word)
	}

	private static func radius(_ url: URL) -> PiLink? {
		let parts = url.path(percentEncoded: true).split(separator: "/", omittingEmptySubsequences: true)
		if parts.count == 3, parts[0] == "j" { return .radiusInvite(url) }
		guard parts.count >= 3, parts[0] == "pi", let organization = parts[1].removingPercentEncoding,
			UUID(uuidString: String(parts[2])) != nil
		else { return nil }
		let route =
			"/" + parts.dropFirst(3).joined(separator: "/") + (url.query(percentEncoded: true).map { "?" + $0 } ?? "")
		return .radiusPi(
			organization: organization, server: parts[2].lowercased(), route: PageRoute.isRoute(route) ? route : "/")
	}

	/// Whether `token` has the form of a link's, `<id>.<secret>` or an owner's secret alone.
	private static func isToken(_ token: String) -> Bool {
		(16...512).contains(token.utf8.count)
			&& token.utf8.allSatisfy { byte in
				switch byte {
				case UInt8(ascii: "a")...UInt8(ascii: "z"), UInt8(ascii: "A")...UInt8(ascii: "Z"),
					UInt8(ascii: "0")...UInt8(ascii: "9"), UInt8(ascii: "."), UInt8(ascii: "_"), UInt8(ascii: "-"),
					UInt8(ascii: "~"):
					true
				default: false
				}
			}
	}
}
