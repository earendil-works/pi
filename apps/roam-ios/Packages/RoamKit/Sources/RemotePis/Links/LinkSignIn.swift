import Foundation
import PiCore

/// Signs in at a Pi's own address, as the Pi's pages do (`apps/roam/plugins/sign-in/link-page.ts`).
struct LinkSignIn: Sendable {
	let origin: URL
	/// The Pi names the sign-in after this value, so that the person finds this device among their sign-ins.
	var userAgent = "Mozilla/5.0 (iPhone; CPU iPhone OS like Mac OS X) AppleWebKit (KHTML, like Gecko) Safari/605"

	enum Answer: Equatable, Sendable {
		case signedIn(token: String, route: String)
		/// The Pi gave what the invite offers to the sign-in that the app already has.
		case joined(route: String)
		/// The invite is for a new person, and the Pi asks for a name.
		case asksName(note: String)
	}

	enum Check: Equatable, Sendable {
		case valid
		case refused
	}

	func follow(path: String, token: String, name: String? = nil, as kept: String? = nil) async throws -> Answer {
		struct Body: Encodable {
			let token: String
			let name: String?
		}
		struct Found: Decodable, Sendable {
			struct Ask: Decodable, Sendable {
				let note: String
			}
			let token: String?
			let open: String?
			let ask: Ask?
		}
		var request = request(path)
		request.httpMethod = "POST"
		request.setValue("application/json", forHTTPHeaderField: "Content-Type")
		if let kept { request.setValue("Bearer \(kept)", forHTTPHeaderField: "Authorization") }
		request.httpBody = try JSONEncoder().encode(Body(token: token, name: name))
		let answer = try await Wire.send(request, to: origin)
		if answer.status == 403 { throw refusal(answer, invite: path.hasSuffix("/invite/")) }
		guard answer.status == 200, let found = try? JSONDecoder().decode(Found.self, from: answer.body) else {
			throw RemoteFailure.notAPi(host: PiLink.host(of: origin))
		}
		if let ask = found.ask { return .asksName(note: ask.note) }
		let route = found.open.flatMap { $0.hasPrefix("/") && PageRoute.isRoute($0) ? $0 : nil } ?? "/"
		if let token = found.token, !token.isEmpty { return .signedIn(token: token, route: route) }
		guard kept != nil, found.open != nil else { throw RemoteFailure.notAPi(host: PiLink.host(of: origin)) }
		return .joined(route: route)
	}

	func check(_ token: String) async throws -> Check {
		var request = request(PageRoute.signedInPath)
		request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
		switch try await Wire.send(request, to: origin).status {
		case 200: return .valid
		case 401: return .refused
		// A proxy gives these answers while the Pi behind it is down.
		case 502, 503, 504: throw RemoteFailure.unreachable(host: PiLink.host(of: origin))
		default: throw RemoteFailure.notAPi(host: PiLink.host(of: origin))
		}
	}

	func signOut(_ token: String) async {
		var request = request("/_pi-roam/sign-out")
		request.httpMethod = "POST"
		request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
		_ = try? await Wire.send(request, to: origin)
	}

	private func request(_ path: String) -> URLRequest {
		var request = URLRequest(url: PageRoute.address(of: path, on: origin))
		request.setValue(userAgent, forHTTPHeaderField: "User-Agent")
		return request
	}

	private func refusal(_ answer: Wire.Answer, invite: Bool) -> RemoteFailure {
		struct Refusal: Decodable {
			let refused: String?
		}
		guard invite else { return .linkUsed }
		return switch (try? JSONDecoder().decode(Refusal.self, from: answer.body))?.refused {
		case "expired": .inviteExpired
		case "gone", "groupGone": .inviteGone
		case "inviter": .inviterGone
		default: .inviteUsed
		}
	}
}
