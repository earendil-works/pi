import Foundation

actor RadiusSession {
	private static let name = "radius.credential"

	private let gateway: URL
	private let secrets: any SecretStore
	private var credential: RadiusCredential?
	/// Grows with every sign-in and sign-out, so that a refresh begun before cannot bring back the old credential.
	private var generation = 0
	/// Set at sign-out.
	///
	/// A connection from before must never read a later account's credential from the same Keychain item.
	private var ended = false
	private var refreshing: Task<RadiusCredential, any Error>?

	init(gateway: URL, secrets: any SecretStore) {
		self.gateway = gateway
		self.secrets = secrets
		credential = secrets.read(Self.name).flatMap { try? JSONDecoder().decode(RadiusCredential.self, from: $0) }
		if credential?.gateway != gateway.absoluteString { credential = nil }
	}

	@discardableResult func signIn(_ credential: RadiusCredential) throws -> RadiusCredential? {
		// Erasing the previous account takes a while, and the person may cancel the sign-in meanwhile.
		try Task.checkCancellation()
		let before = stored()
		try secrets.write(try JSONEncoder().encode(credential), as: Self.name)
		self.credential = credential
		drop()
		return before
	}

	func signOut() -> RadiusCredential? {
		let before = stored()
		ended = true
		credential = nil
		secrets.remove(Self.name)
		drop()
		return before
	}

	func send(_ request: URLRequest) async throws -> Wire.Answer {
		let token = try await bearer(refusing: nil)
		let answer = try await Wire.send(signed(request, token), to: gateway)
		guard answer.status == 401 else { return answer }
		let again = try await Wire.send(signed(request, try await bearer(refusing: token)), to: gateway)
		if again.status == 401 { throw RemoteFailure.signInEnded }
		return again
	}

	private func signed(_ request: URLRequest, _ token: String) -> URLRequest {
		var request = request
		request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
		return request
	}

	private func bearer(refusing refused: String?) async throws -> String {
		guard let current = stored() else { throw RemoteFailure.signedOut }
		if current.access != refused, current.expires > .now { return current.access }
		let asked = generation
		let task =
			refreshing
			?? Task { [gateway] in
				try await RadiusOAuth(gateway: gateway).refresh(current)
			}
		refreshing = task
		do {
			let fresh = try await task.value
			if asked == generation, refreshing == task {
				refreshing = nil
				credential = fresh
				try secrets.write(try JSONEncoder().encode(fresh), as: Self.name)
			}
		} catch {
			if asked == generation, refreshing == task {
				refreshing = nil
				if error as? RemoteFailure == .signInEnded {
					credential = nil
					secrets.remove(Self.name)
				}
			}
			throw error
		}
		guard asked == generation, let access = credential?.access else { throw RemoteFailure.signedOut }
		return access
	}

	/// The credential, read again if it is missing.
	///
	/// The Keychain cannot be read while the device is locked.
	private func stored() -> RadiusCredential? {
		guard !ended else { return nil }
		if credential == nil, let kept = secrets.read(Self.name) {
			credential = try? JSONDecoder().decode(RadiusCredential.self, from: kept)
			if credential?.gateway != gateway.absoluteString { credential = nil }
		}
		return credential
	}

	private func drop() {
		generation += 1
		refreshing?.cancel()
		refreshing = nil
	}
}
