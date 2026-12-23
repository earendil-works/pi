import Foundation
import OSLog

/// Radius's API with the app's sign-in.
///
/// No answer is trusted. A Pi whose id or organization does not fit is left out, and a grant's address is checked
/// before the app uses it.
struct RadiusAPI: Sendable {
	let gateway: URL
	let session: RadiusSession

	struct Listed: Codable, Hashable, Sendable {
		let server: String
		let organization: String
		let organizationName: String
		let name: String?
		let state: RemotePi.State
		let hostBridge: Bool
		let shared: Bool
	}

	func account() async throws -> RadiusAccount {
		struct Answer: Decodable, Sendable {
			struct Actor: Decodable, Sendable {
				let principalId: String
				let email: String?
				let name: String?
			}
			struct Organization: Decodable, Sendable {
				let id: String
				let name: String?
			}
			let actor: Actor
			let organization: Organization
		}
		let who = try await get("v1/context").decoded(Answer.self)
		var user = who.actor.email ?? who.actor.name
		if user == nil {
			user = await memberName(who.actor.principalId, in: who.organization.id)
		}
		return RadiusAccount(
			gateway: gateway.absoluteString, principal: who.actor.principalId, organization: who.organization.id,
			organizationName: who.organization.name ?? "Radius", user: user)
	}

	func pis(of account: RadiusAccount) async throws -> [Listed] {
		struct Answer: Decodable, Sendable {
			struct Server: Decodable, Sendable {
				struct Organization: Decodable, Sendable {
					let id: String
					let name: String
				}
				let serverId: String
				let kind: String
				let name: String?
				let organization: Organization
				let status: String
				let shared: Bool?
				let bridge: String?
			}
			let servers: [Server]
		}
		let answer = try await get("v1/pi/servers", query: ["kind": "pi"])
		if answer.status == 404, isNotEnabled(answer) { throw RemoteFailure.notEnabled }
		var seen: Set<[String]> = []
		return try answer.decoded(Answer.self).servers.compactMap { server in
			guard server.kind == "pi", UUID(uuidString: server.serverId) != nil,
				server.serverId == server.serverId.lowercased(), !server.organization.id.isEmpty,
				server.shared == true || server.organization.id == account.organization,
				seen.insert([server.organization.id, server.serverId]).inserted
			else { return nil }
			let state: RemotePi.State =
				switch server.status {
				case "online": .online
				case "offline": .offline
				default: .unknown
				}
			return Listed(
				server: server.serverId, organization: server.organization.id,
				organizationName: server.organization.name, name: server.name.flatMap { $0.isEmpty ? nil : $0 },
				state: state, hostBridge: server.bridge == "pi-host", shared: server.shared == true)
		}
	}

	func grant(server: String, organization: String) async throws -> URL {
		struct Answer: Decodable, Sendable {
			let url: String
		}
		var request = request("v1/pi/servers/\(organization)/\(server)/open", query: ["path": "/"])
		request.httpMethod = "POST"
		let answer = try await session.send(request)
		if answer.status == 404 { throw isNotEnabled(answer) ? RemoteFailure.notEnabled : .notListed }
		guard let grant = URL(string: try answer.decoded(Answer.self).url), Wire.isTrusted(grant) else {
			throw RemoteFailure.radiusFailed(status: 0)
		}
		return grant
	}

	private func memberName(_ principal: String, in organization: String) async -> String? {
		struct Answer: Decodable, Sendable {
			struct Member: Decodable, Sendable {
				let email: String?
				let displayName: String?
			}
			let member: Member
		}
		let answer = try? await get("v1/organizations/\(organization)/members/\(principal)").decoded(Answer.self)
		return [answer?.member.displayName, answer?.member.email].compactMap(\.self).first { !$0.isEmpty }
	}

	private func isNotEnabled(_ answer: Wire.Answer) -> Bool {
		struct Problem: Decodable, Sendable {
			let error: String
		}
		return (try? JSONDecoder().decode(Problem.self, from: answer.body))?.error == "pi_shell_not_enabled"
	}

	private func get(_ path: String, query: [String: String] = [:]) async throws -> Wire.Answer {
		try await session.send(request(path, query: query))
	}

	private func request(_ path: String, query: [String: String] = [:]) -> URLRequest {
		var url = gateway
		for part in path.split(separator: "/") { url.append(path: String(part)) }
		return URLRequest(url: url.appending(queryItems: query.map { URLQueryItem(name: $0, value: $1) }))
	}
}

extension Logger {
	/// The package's log, which must never hold a token, a link, or a name.
	static let remotePis = Logger(subsystem: Bundle.main.bundleIdentifier ?? "pi-roam", category: "remote-pis")
}
