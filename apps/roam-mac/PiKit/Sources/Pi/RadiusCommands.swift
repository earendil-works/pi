// The Radius plugin's server commands as the app reads them (`apps/roam/plugins/radius/commands.ts`), run on a Pi's
// command channel (CommandChannel.swift): the app holds no Radius token, it asks the Pi signed in to Radius. Five of
// them: `radius-status`, which names the Radius server id the Pi registered as and the name an owner gave it at Radius
// (This Mac's Pis say both, ThisMacSource.swift) and the Pi's sign-in (the menu bar item's, RadiusAccountSignIn.swift);
// `radius-pis`, the default Pi's account's own Pis and the Pis others share with it (RadiusSource.swift);
// `radius-open`, a one-minute grant that opens one of them on its Radius origin, a shared one in its organization
// (RadiusConnection.swift); `radius-login` the browser's way, which starts the default Pi's sign-in and gives Radius's
// authorize address for the person's browser (`RadiusSignIn`): Radius sends the browser back to the Pi's own callback,
// which finishes it. An older default Pi refuses the way (`failed`) or answers with a device code: no browser sign-in
// then. And `radius-logout`, which signs the Pi out and answers its sign-in as `radius-status` does.
//
// Their answers are wire input, a trust boundary: a value of another shape is refused (`unexpected`), a server id is a
// lowercase UUID as Radius gives it (`RadiusServerId` in the plugin's `contract.ts`), a gateway an http(s) address with
// a host, a grant and an authorize address https addresses with a host (http only on this Mac's loopback, for
// stand-ins) and no user or password, a grant's origin the Pi's, a signed-in sign-in's organization named. In a
// listing, a Pi without a server id is left out (logged), and so is a shared one without its organization; a Pi listed
// twice (its organization and server id) is listed once, a status the app has no word for is `unknown`, a Pi whose
// host bridge is not said speaks none. An empty name, a Pi's or `radius-status`'s, is none.

import Foundation
import OSLog

/// What `radius-status` says beside the sign-in.
struct RadiusStatus: Equatable, Sendable {
	/// The Radius server id the Pi registered as; none before its first link.
	let server: String?
	/// The name an owner gave the Pi at Radius; none while Radius has the device's name, and from an older Pi.
	let name: String?
}

/// How the person signs the default Pi in to Radius: in their browser, the default Pi starting the sign-in.
struct RadiusSignIn: Hashable, Sendable {
	/// The default Pi's command channel.
	let channel: CommandChannel

	/// Why the default Pi started no browser sign-in.
	enum Refusal: Error, Equatable {
		/// It answered another way, or no address the app opens: an older Pi.
		case noBrowserWay
	}

	/// Starts a sign-in in the browser (`radius-login` the browser's way): Radius's authorize address to open there.
	func start() async throws -> URL {
		try await channel.radiusLogin()
	}
}

/// A Pi's Radius sign-in, as `radius-status` and `radius-logout` say it, as far as the menu bar item reads it.
enum RadiusAccountState: Equatable, Sendable {
	/// Signed out, a sign-in under way, or to sign in again: the person signs in.
	case signedOut
	/// Signed in to the organization named `organization`.
	///
	/// No one's name: the line the menu bar item shows names the organization alone, as p2-mac's did.
	case signedIn(organization: String)
}

/// What `radius-pis` answers.
enum RadiusPis: Equatable, Sendable {
	/// The Pi is not signed in to Radius, or must sign in again.
	case signedOut
	/// Radius does not offer Pi to the account.
	case notEnabled
	/// The account's own Pis and the Pis others share with it, in the order Radius lists them.
	case pis(RadiusAccount, [Listed])

	/// A Pi as `radius-pis` lists it.
	struct Listed: Equatable, Sendable {
		/// Its Radius server id.
		let server: String
		/// The name it reported, if any.
		let name: String?
		/// Its state: online is running, offline stopped.
		let state: Pi.State
		/// Whether its page speaks the host bridge (a p3 or a Pi Roam Pi): known only while it is online.
		let hostBridge: Bool
		/// Whose it is.
		var whose = Whose.own
	}

	/// Whose a listed Pi is.
	enum Whose: Equatable, Sendable {
		/// The account's own, in the account's organization.
		case own
		/// Another person's, shared with the account, in the organization `organization` (its id) named
		/// `organizationName`: any organization, the account's too.
		case shared(organization: String, organizationName: String)
	}
}

/// What `radius-open` answers.
enum RadiusGrant: Equatable, Sendable {
	/// The grant's address: it opens the Pi's page on the Pi's Radius origin, valid about a minute.
	case grant(URL)
	/// The Pi is not signed in to Radius, or must sign in again.
	case signedOut
	/// Radius does not offer Pi to the account.
	case notEnabled
	/// Radius has no Pi the account may open with that server id in that organization.
	case notFound
}

/// The Radius account a Pi is signed in to.
struct RadiusAccount: Equatable, Sendable {
	/// Its gateway's address.
	let gateway: String
	/// Its organization's id.
	let organization: String
	/// Its organization's name.
	let organizationName: String
}

extension CommandChannel {
	/// Runs `radius-status`: the Pi's Radius server id and the name an owner gave it there.
	@concurrent func radiusStatus() async throws -> RadiusStatus {
		struct Answer: Decodable, Sendable {
			let server: String?
			let name: String?
		}
		let answer = try await run("radius-status", as: Answer.self)
		guard answer.server.map(isRadiusServerID) ?? true else {
			throw CommandChannelError.unexpected("radius-status named no Radius server id")
		}
		return RadiusStatus(server: answer.server, name: answer.name.flatMap { $0.isEmpty ? nil : $0 })
	}

	/// Runs `radius-login` the browser's way: Radius's authorize address, for the person's browser.
	@concurrent func radiusLogin() async throws -> URL {
		struct Answer: Decodable, Sendable {
			let status: String?
			let way: String?
			let url: String?
		}
		let answer = try await run("radius-login", args: ["way": "browser"], as: Answer.self)
		guard answer.status == "signingIn", answer.way == "browser", let url = answer.url.flatMap(URL.init(string:)),
			isRadiusAddress(url)
		else { throw RadiusSignIn.Refusal.noBrowserWay }
		return url
	}

	/// Runs the sign-in command `name` (`radius-status` or `radius-logout`): the Pi's sign-in as it answers it.
	@concurrent func radiusAccount(_ name: String) async throws -> RadiusAccountState {
		struct Answer: Decodable, Sendable {
			let status: String
			let organization: String?
		}
		let answer = try await run(name, as: Answer.self)
		switch answer.status {
		case "signedOut", "signingIn", "signInAgain":
			return .signedOut
		case "signedIn":
			guard let organization = answer.organization, !organization.isEmpty else {
				throw CommandChannelError.unexpected("\(name) answered a sign-in without its organization")
			}
			return .signedIn(organization: organization)
		default:
			throw CommandChannelError.unexpected("\(name) answered \(answer.status)")
		}
	}

	/// Runs `radius-pis`: the account's own Pis, or why there are none.
	@concurrent func radiusPis() async throws -> RadiusPis {
		struct Answer: Decodable, Sendable {
			struct Organization: Decodable, Sendable {
				let id: String
				let name: String
			}
			struct Listed: Decodable, Sendable {
				let server: String?
				let name: String?
				let status: String?
				let hostBridge: Bool?
				let shared: Bool?
				let organization: Organization?
			}
			let kind: String
			let gateway: String?
			let organization: Organization?
			let pis: [Listed]?
		}
		let answer = try await run("radius-pis", as: Answer.self)
		switch answer.kind {
		case "signedOut": return .signedOut
		case "notEnabled": return .notEnabled
		case "pis": break
		default: throw CommandChannelError.unexpected("radius-pis answered \(answer.kind)")
		}
		guard let gateway = answer.gateway, isRadiusGateway(gateway), let organization = answer.organization,
			!organization.id.isEmpty, let pis = answer.pis
		else { throw CommandChannelError.unexpected("radius-pis answered Pis without their account") }
		var seen: Set<RadiusPiKey> = []
		let listed = pis.compactMap { pi -> RadiusPis.Listed? in
			guard let server = pi.server, isRadiusServerID(server) else {
				Logger.radius.error("Radius: radius-pis listed a Pi without a Radius server id: left out")
				return nil
			}
			let whose: RadiusPis.Whose
			switch (pi.shared, pi.organization) {
			case (true?, let organization?) where !organization.id.isEmpty:
				whose = .shared(organization: organization.id, organizationName: organization.name)
			case (true?, _):
				Logger.radius.error("Radius: radius-pis listed a shared Pi without its organization: left out")
				return nil
			case (false?, _), (nil, _):
				whose = .own
			}
			let key = RadiusPiKey(organization: whose.organization(own: organization.id), server: server)
			guard seen.insert(key).inserted else { return nil }
			return RadiusPis.Listed(
				server: server, name: pi.name.flatMap { $0.isEmpty ? nil : $0 },
				state: pi.status.flatMap { radiusStates[$0] } ?? .unknown, hostBridge: pi.hostBridge ?? false,
				whose: whose)
		}
		return .pis(
			RadiusAccount(gateway: gateway, organization: organization.id, organizationName: organization.name), listed)
	}
}

extension CommandChannel {
	/// Runs `radius-open` for the Pi `server` at `path` (a route of its page), in `organization` when it names one (a
	/// Pi shared with the account, in its organization: older Pis take no organization and open the account's own):
	/// a grant, or why there is none.
	@concurrent func radiusOpen(server: String, path: String, organization: String? = nil) async throws -> RadiusGrant {
		struct Answer: Decodable, Sendable {
			let kind: String
			let url: String?
		}
		var args = ["server": server, "path": path]
		if let organization { args["organization"] = organization }
		let answer = try await run("radius-open", args: args, as: Answer.self)
		switch answer.kind {
		case "signedOut": return .signedOut
		case "notEnabled": return .notEnabled
		case "notFound": return .notFound
		case "grant": break
		default: throw CommandChannelError.unexpected("radius-open answered \(answer.kind)")
		}
		guard let url = answer.url.flatMap(URL.init(string:)), isRadiusAddress(url) else {
			throw CommandChannelError.unexpected("radius-open answered no grant the app takes")
		}
		return .grant(url)
	}
}

/// Whether `url` is an address of Radius's the app opens (a grant's, whose origin the window then trusts as the Pi's;
/// an authorize address, for the browser): https with a host, or http on this Mac's loopback (a stand-in's), with no
/// user or password.
private func isRadiusAddress(_ url: URL) -> Bool {
	guard let host = url.host(), !host.isEmpty, url.user == nil, url.password == nil, Origin(url) != nil else {
		return false
	}
	return url.scheme == "https" || (url.scheme == "http" && ["127.0.0.1", "localhost"].contains(host))
}

/// A listed Pi's identity at Radius: a server id is unique within its organization.
private struct RadiusPiKey: Hashable {
	let organization: String
	let server: String
}

extension RadiusPis.Whose {
	/// The id of the organization the Pi is in, for an account in the organization `own`.
	func organization(own: String) -> String {
		switch self {
		case .own: own
		case .shared(let organization, _): organization
		}
	}
}

/// The states `radius-pis` gives, by their codes: Radius knows whether a Pi is connected, not whether it starts.
private let radiusStates: [String: Pi.State] = ["online": .running, "offline": .stopped, "unknown": .unknown]

/// Whether `text` is a Radius server id: a UUID in lowercase hex, as Radius gives it.
func isRadiusServerID(_ text: String) -> Bool {
	let groups = text.split(separator: "-", omittingEmptySubsequences: false)
	return groups.map(\.count) == [8, 4, 4, 4, 12]
		&& groups.allSatisfy { $0.unicodeScalars.allSatisfy { ("0"..."9").contains($0) || ("a"..."f").contains($0) } }
}

/// Whether `text` is a Radius gateway's address: http or https, with a host.
func isRadiusGateway(_ text: String) -> Bool {
	guard let url = URL(string: text), let host = url.host(), !host.isEmpty else { return false }
	return url.scheme == "https" || url.scheme == "http"
}
