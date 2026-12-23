import CryptoKit
import Foundation
import PiCore

/// Radius's sign-in endpoints at `gateway`, used as Pi uses them (`packages/ai/src/auth/oauth/radius.ts`).
struct RadiusOAuth: Sendable {
	static let clientID = "pi-gateway"
	static let scope = "gateway offline_access"
	private static let product = "pi-roam"
	private static let deviceGrant = "urn:ietf:params:oauth:grant-type:device_code"

	let gateway: URL

	struct Authorization: Sendable {
		let page: URL
		let redirect: URL
		let verifier: String
	}

	struct Device: Sendable {
		let deviceCode: String
		let userCode: String
		let page: URL
		let filled: URL
		let expires: Date
		let interval: Duration
	}

	enum DevicePoll: Equatable, Sendable {
		case granted(RadiusCredential)
		case pending
		case slowDown
	}

	func authorization(redirect: URL, state: String) async throws -> Authorization {
		struct Discovery: Decodable, Sendable {
			let authorizationEndpoint: String
		}
		let answer = try await Wire.send(URLRequest(url: gateway.appending(path: "v1/oauth")), to: gateway)
		let discovery = try answer.decoded(Discovery.self)
		guard let endpoint = URL(string: discovery.authorizationEndpoint), Wire.isTrusted(endpoint),
			var page = URLComponents(url: endpoint, resolvingAgainstBaseURL: false)
		else { throw RemoteFailure.radiusFailed(status: 0) }
		let verifier = Self.random(bytes: 48)
		page.queryItems = [
			.init(name: "response_type", value: "code"),
			.init(name: "client_id", value: Self.clientID),
			.init(name: "redirect_uri", value: redirect.absoluteString),
			.init(name: "scope", value: Self.scope),
			.init(name: "code_challenge", value: Data(SHA256.hash(data: Data(verifier.utf8))).base64URL),
			.init(name: "code_challenge_method", value: "S256"),
			.init(name: "handoff", value: "url"),
			.init(name: "state", value: state),
			.init(name: "product", value: Self.product),
		]
		return Authorization(page: page.url!, redirect: redirect, verifier: verifier)
	}

	func exchange(_ code: String, of authorization: Authorization) async throws -> RadiusCredential {
		try await token([
			"grant_type": "authorization_code", "redirect_uri": authorization.redirect.absoluteString, "code": code,
			"code_verifier": authorization.verifier,
		])
	}

	func device() async throws -> Device {
		struct Answer: Decodable, Sendable {
			let deviceCode: String
			let userCode: String
			let verificationUri: String
			let verificationUriComplete: String?
			let expiresIn: Double
			let interval: Double?
		}
		let request = form("v1/oauth/device", ["scope": Self.scope, "product": Self.product])
		let answer = try await Wire.send(request, to: gateway).decoded(Answer.self)
		guard let page = URL(string: answer.verificationUri), Wire.isTrusted(page) else {
			throw RemoteFailure.radiusFailed(status: 0)
		}
		let filled = answer.verificationUriComplete.flatMap(URL.init(string:))
		return Device(
			deviceCode: answer.deviceCode, userCode: answer.userCode, page: page,
			filled: filled.flatMap { Origin($0) == Origin(page) ? $0 : nil } ?? page,
			expires: Date(timeIntervalSinceNow: answer.expiresIn), interval: .seconds(max(1, answer.interval ?? 5)))
	}

	func poll(_ device: Device) async throws -> DevicePoll {
		do {
			return .granted(try await token(["grant_type": Self.deviceGrant, "device_code": device.deviceCode]))
		} catch Refused.oauth("authorization_pending", _) {
			return .pending
		} catch Refused.oauth("slow_down", _) {
			return .slowDown
		} catch Refused.oauth("expired_token", _) {
			throw RemoteFailure.codeExpired
		} catch Refused.oauth("access_denied", _) {
			throw RemoteFailure.signInDenied
		} catch Refused.oauth(_, let status) {
			throw RemoteFailure.radiusFailed(status: status)
		}
	}

	func refresh(_ credential: RadiusCredential) async throws -> RadiusCredential {
		do {
			return try await token(["grant_type": "refresh_token", "refresh_token": credential.refresh])
		} catch Refused.oauth(_, let status) {
			// Status 429 means too many requests, and says nothing about the sign-in.
			throw status == 429 ? RemoteFailure.radiusFailed(status: status) : RemoteFailure.signInEnded
		}
	}

	func revoke(_ credential: RadiusCredential) async -> Bool {
		let request = form("v1/oauth/revoke", ["token": credential.refresh, "token_type_hint": "refresh_token"])
		return (try? await Wire.send(request, to: gateway).status == 200) ?? false
	}

	private enum Refused: Error {
		case oauth(String, status: Int)
	}

	private func token(_ fields: [String: String]) async throws -> RadiusCredential {
		struct Answer: Decodable, Sendable {
			let accessToken: String
			let refreshToken: String
			let expiresIn: Double
		}
		struct Problem: Decodable, Sendable {
			let error: String
		}
		let answer = try await Wire.send(form("v1/oauth/token", fields), to: gateway)
		if (400..<500).contains(answer.status) {
			let error = (try? JSONDecoder().decode(Problem.self, from: answer.body))?.error
			throw Refused.oauth(error ?? "", status: answer.status)
		}
		let granted = try answer.decoded(Answer.self)
		return RadiusCredential(
			access: granted.accessToken, refresh: granted.refreshToken,
			expires: Date(timeIntervalSinceNow: granted.expiresIn - 60), gateway: gateway.absoluteString)
	}

	private func form(_ path: String, _ fields: [String: String]) -> URLRequest {
		var request = URLRequest(url: gateway.appending(path: path))
		request.httpMethod = "POST"
		request.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
		var unreserved = CharacterSet.alphanumerics
		unreserved.insert(charactersIn: "-._~")
		request.httpBody = Data(
			fields.merging(["client_id": Self.clientID]) { $1 }
				.map { "\($0)=\($1.addingPercentEncoding(withAllowedCharacters: unreserved)!)" }
				.sorted().joined(separator: "&").utf8)
		return request
	}

	static func random(bytes: Int) -> String {
		var random = SystemRandomNumberGenerator()
		return Data((0..<bytes).map { _ in UInt8.random(in: .min ... .max, using: &random) }).base64URL
	}
}

extension Data {
	/// Base64url without padding (RFC 4648 §5).
	fileprivate var base64URL: String {
		base64EncodedString().replacing("+", with: "-").replacing("/", with: "_").replacing("=", with: "")
	}
}
