import Foundation
import Network
import Synchronization

/// The loopback address that a browser sign-in returns to (RFC 8252, section 7.3).
///
/// Any app on the device can connect to it, so only a request with the sign-in's `state` counts.
final class OAuthLoopback: Sendable {
	let redirect: URL

	private struct State {
		var listener: NWListener?
		var result: Result<String, any Error>?
		var waiting: CheckedContinuation<String, any Error>?
	}

	private static let path = "/oauth/callback"
	private let state = Mutex(State())
	private let port: NWEndpoint.Port
	private let expected: String
	/// The app's scheme, whose redirect closes the browser's sheet and carries no code.
	private let after: URL

	static func start(state: String, after: URL) async throws -> OAuthLoopback {
		let (listener, port) = try await listen(on: .any)
		return OAuthLoopback(listener, port: port, expected: state, after: after)
	}

	private init(_ listener: NWListener, port: NWEndpoint.Port, expected: String, after: URL) {
		self.port = port
		self.expected = expected
		self.after = after
		redirect = URL(string: "http://127.0.0.1:\(port.rawValue)\(Self.path)")!
		adopt(listener)
	}

	func code() async throws -> String {
		try await withTaskCancellationHandler {
			try await withCheckedThrowingContinuation { continuation in
				let result = state.withLock { state in
					if state.result == nil { state.waiting = continuation }
					return state.result
				}
				if let result { continuation.resume(with: result) }
			}
		} onCancel: {
			finish(.failure(CancellationError()))
		}
	}

	func pause() {
		state.withLock { state in
			state.listener?.cancel()
			state.listener = nil
		}
	}

	func resume() async {
		guard state.withLock({ $0.result == nil }) else { return }
		pause()
		// The system frees the port a moment after the listener was cancelled.
		for _ in 0..<20 {
			if let (listener, _) = try? await Self.listen(on: port) {
				if state.withLock({ $0.result == nil }) { adopt(listener) } else { listener.cancel() }
				return
			}
			guard (try? await Task.sleep(for: .milliseconds(100))) != nil else { return }
		}
		finish(.failure(RemoteFailure.callbackLost))
	}

	func stop() {
		finish(.failure(CancellationError()))
		pause()
	}

	private func finish(_ result: Result<String, any Error>) {
		let waiting = state.withLock { state in
			guard state.result == nil else { return nil as CheckedContinuation<String, any Error>? }
			state.result = result
			defer { state.waiting = nil }
			return state.waiting
		}
		waiting?.resume(with: result)
	}

	private func adopt(_ listener: NWListener) {
		listener.newConnectionHandler = { [weak self] connection in
			guard let self else { return connection.cancel() }
			answer(connection)
		}
		state.withLock { state in
			state.listener?.cancel()
			state.listener = listener
		}
	}

	private static let queue = DispatchQueue(label: "oauth-loopback")

	private static func listen(on port: NWEndpoint.Port) async throws -> (NWListener, NWEndpoint.Port) {
		let parameters = NWParameters.tcp
		parameters.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: port)
		parameters.allowLocalEndpointReuse = true
		let listener = try NWListener(using: parameters)
		return try await withCheckedThrowingContinuation { continuation in
			let resumed = Mutex(false)
			listener.newConnectionHandler = { $0.cancel() }
			listener.stateUpdateHandler = { state in
				let result: Result<(NWListener, NWEndpoint.Port), any Error>? =
					switch state {
					case .ready: .success((listener, listener.port ?? port))
					case .failed(let error), .waiting(let error): .failure(error)
					default: nil
					}
				guard let result,
					resumed.withLock({ done in
						defer { done = true }
						return !done
					})
				else { return }
				if case .failure = result { listener.cancel() }
				continuation.resume(with: result)
			}
			listener.start(queue: queue)
		}
	}

	private func answer(_ connection: NWConnection) {
		connection.start(queue: Self.queue)
		Self.queue.asyncAfter(deadline: .now() + 10) { [weak connection] in connection?.cancel() }
		readRequest(connection, prefix: Data())
	}

	private func readRequest(_ connection: NWConnection, prefix: Data) {
		let limit = 16 * 1024
		connection.receive(minimumIncompleteLength: 1, maximumLength: limit - prefix.count) {
			[weak self] data, _, complete, error in
			guard let self, let data else { return connection.cancel() }
			let request = prefix + data
			// TCP can split the request anywhere, even inside the code.
			let end = request.firstIndex(of: 10)
			if end == nil, !complete, error == nil, request.count < limit {
				return readRequest(connection, prefix: request)
			}
			let line = end.map { String(decoding: request[..<$0], as: UTF8.self) } ?? ""
			let words = line.split(separator: " ")
			let url = words.count > 1 && words[0] == "GET" ? URLComponents(string: "http://127.0.0.1\(words[1])") : nil
			let fields = Dictionary(
				(url?.queryItems ?? []).map { ($0.name, $0.value ?? "") }, uniquingKeysWith: { first, _ in first })
			let ours = url?.path == Self.path && fields["state"] == expected
			let head =
				ours
				? "HTTP/1.1 302 Found\r\nLocation: \(after.absoluteString)\r\n"
				: "HTTP/1.1 400 Bad Request\r\n"
			let answer = head + "Content-Length: 0\r\nConnection: close\r\nCache-Control: no-store\r\n\r\n"
			// The code closes the sheet, so the browser must get its answer first.
			connection.send(
				content: Data(answer.utf8),
				completion: .contentProcessed { [self] _ in
					connection.cancel()
					guard ours else { return }
					if let code = fields["code"], !code.isEmpty {
						finish(.success(code))
					} else {
						finish(.failure(RemoteFailure.signInDenied))
					}
				})
		}
	}
}
