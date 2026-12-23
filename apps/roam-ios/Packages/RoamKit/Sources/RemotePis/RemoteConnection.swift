import Foundation
import OSLog
import PiCore

/// How a page signs in.
public enum RemoteSignIn: Equatable, Sendable {
	/// By posting to this address from the Pi's `/_pi-roam/signed-in` document.
	///
	/// The fragment is the token, which is empty without one. The page keeps the token that it gets back.
	case link(URL)
	/// With this token, which the page stores.
	case token(String)
}

/// A navigation that shows the Pi was lost, so that the window must sign in again.
public struct RemoteLoss: Equatable, Sendable {
	/// The route that the navigation names, if any.
	public let route: String?
}

/// How a window reaches a remote Pi and signs in to it.
public struct RemoteConnection: Sendable {
	enum Route: Sendable {
		case radius(api: RadiusAPI, account: RadiusAccount?, organization: String, server: String)
		case token(LinkedPi, any SecretStore)
		case relayed(LinkedPi)
		case gone
	}

	/// The identifier of the Pi's website data store.
	public let dataStoreID: UUID
	let route: Route
	let cookies: any ViewCookieJar

	/// Asks for the Pi, and returns the origin of its page.
	///
	/// Throws a `RemoteFailure`.
	public func origin() async throws -> URL {
		switch route {
		case .radius:
			let grant = try await grant()
			guard let origin = Origin(grant).flatMap({ URL(string: $0.serialized) }) else {
				throw RemoteFailure.piUnknown
			}
			let cookie: HTTPCookie
			do {
				cookie = try await ViewCookie.exchange(grant)
			} catch {
				throw RemoteFailure.of(error, host: grant.host() ?? "Radius")
			}
			await cookies.set(cookie)
			return origin
		case .token(let pi, let secrets):
			guard let token = Self.token(of: pi, in: secrets) else { throw RemoteFailure.needsNewLink }
			guard try await LinkSignIn(origin: pi.origin).check(token) == .valid else {
				throw RemoteFailure.needsNewLink
			}
			return pi.origin
		case .relayed(let pi):
			// Any answer shows that the Pi is there. The page's own store holds what lets it in, so the status says
			// nothing here.
			_ = try await Wire.send(URLRequest(url: pi.origin.appending(path: PageRoute.signedInPath)), to: pi.origin)
			return pi.origin
		case .gone: throw RemoteFailure.notListed
		}
	}

	/// How the page at `origin` signs in when its stored sign-in is not valid.
	public func signIn(on origin: URL) async throws -> RemoteSignIn {
		switch route {
		case .radius, .relayed: return .link(PageRoute.address(of: "/_pi-roam/sign-in/radius/", on: origin))
		case .token(let pi, let secrets):
			guard let token = Self.token(of: pi, in: secrets) else { throw RemoteFailure.needsNewLink }
			return .token(token)
		case .gone: throw RemoteFailure.notListed
		}
	}

	/// Renews the view cookie of a Radius Pi until the task is cancelled.
	///
	/// A renewal that was due while iOS suspended the app runs when the app returns.
	public func keepUp() async {
		guard case .radius = route else { return }
		var wait = ViewCookie.renewEvery
		while (try? await Task.sleep(for: wait)) != nil {
			do {
				await cookies.set(try await ViewCookie.exchange(try await grant()))
				wait = ViewCookie.renewEvery
			} catch {
				// The error itself may hold the grant's address, which signs in.
				Logger.remotePis.error("view cookie not renewed: \(error.code, privacy: .public)")
				wait = ViewCookie.retryAfter
			}
		}
	}

	/// The loss that a navigation of the page on `origin` to `url` shows, if any.
	public func loss(at url: URL, from origin: URL) -> RemoteLoss? {
		switch route {
		case .token, .gone: return nil
		case .radius, .relayed: break
		}
		guard url.path() == "/pi/forward", !PageRoute.sameOrigin(url, origin) else { return nil }
		let path = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "path" }
		return RemoteLoss(route: path?.value.flatMap { $0.hasPrefix("/") && PageRoute.isRoute($0) ? $0 : nil })
	}

	private func grant() async throws -> URL {
		guard case .radius(let api, let account, let organization, let server) = route else {
			throw RemoteFailure.notListed
		}
		guard let account else { throw RemoteFailure.signedOut }
		let listed = try await api.pis(of: account).first { $0.server == server && $0.organization == organization }
		switch listed?.state {
		case .online: return try await api.grant(server: server, organization: organization)
		case .offline: throw RemoteFailure.piOffline
		case .notAnswering, .signedOut, .unknown: throw RemoteFailure.piUnknown
		case nil: throw RemoteFailure.notListed
		}
	}

	private static func token(of pi: LinkedPi, in secrets: any SecretStore) -> String? {
		secrets.read(pi.secret).map { String(decoding: $0, as: UTF8.self) }
	}
}
