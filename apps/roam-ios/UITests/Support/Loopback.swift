import Dispatch
import Foundation
import Network

/// An HTTP server on 127.0.0.1 in the test runner.
///
/// It runs on queues of its own, because the tests hold the main thread while they wait for the app.
final class Loopback: Sendable {
	struct Request {
		let method: String
		let path: String
		let headers: [String: String]
	}

	struct Answer {
		var status = "200 OK"
		var type = "text/html; charset=utf-8"
		var headers: [String: String] = [:]
		var body = Data()
	}

	private let listener: NWListener
	private let queue = DispatchQueue(label: "stand-in", attributes: .concurrent)

	init(port: UInt16, answer: @escaping @Sendable (Request) -> Answer) throws {
		let parameters = NWParameters.tcp
		// A test runner that ended a moment ago leaves its connections waiting on the port.
		parameters.allowLocalEndpointReuse = true
		parameters.requiredLocalEndpoint = .hostPort(host: .ipv4(.loopback), port: .init(integerLiteral: port))
		listener = try NWListener(using: parameters)
		listener.newConnectionHandler = { [queue] connection in
			connection.start(queue: queue)
			Self.serve(connection, received: Data(), answer: answer)
		}
		let started = DispatchSemaphore(value: 0)
		listener.stateUpdateHandler = { state in
			switch state {
			case .ready, .failed, .waiting: started.signal()
			default: break
			}
		}
		listener.start(queue: queue)
		guard started.wait(timeout: .now() + 10) == .success, case .ready = listener.state else {
			let state = listener.state
			listener.cancel()
			throw Failure(description: "127.0.0.1:\(port) can't be listened on: \(state)")
		}
	}

	struct Failure: Error, CustomStringConvertible {
		let description: String
	}

	private static func serve(
		_ connection: NWConnection, received: Data, answer: @escaping @Sendable (Request) -> Answer
	) {
		connection.receive(minimumIncompleteLength: 1, maximumLength: 64 * 1024) { data, _, isComplete, error in
			let received = received + (data ?? Data())
			if let request = request(in: received) {
				connection.send(
					content: bytes(of: answer(request)), contentContext: .finalMessage,
					completion: .contentProcessed { _ in connection.cancel() })
			} else if isComplete || error != nil {
				// WebKit opens connections that it sends nothing on.
				connection.cancel()
			} else {
				serve(connection, received: received, answer: answer)
			}
		}
	}

	private static func request(in received: Data) -> Request? {
		guard let end = received.firstRange(of: Data("\r\n\r\n".utf8)) else { return nil }
		let lines = String(decoding: received[..<end.lowerBound], as: UTF8.self).components(separatedBy: "\r\n")
		let first = lines[0].split(separator: " ")
		guard first.count == 3 else { return nil }
		var headers: [String: String] = [:]
		for line in lines.dropFirst() {
			let field = line.split(separator: ":", maxSplits: 1)
			guard field.count == 2 else { continue }
			headers[field[0].lowercased()] = field[1].trimmingCharacters(in: .whitespaces)
		}
		guard received.count - end.upperBound >= Int(headers["content-length"] ?? "") ?? 0 else { return nil }
		let path = first[1].prefix { $0 != "?" }
		return Request(method: String(first[0]), path: String(path), headers: headers)
	}

	private static func bytes(of answer: Answer) -> Data {
		var headers = answer.headers
		headers["Content-Type"] = answer.type
		headers["Content-Length"] = String(answer.body.count)
		headers["Cache-Control"] = "no-store"
		headers["Connection"] = "close"
		let head = headers.map { "\($0): \($1)\r\n" }.joined()
		return Data("HTTP/1.1 \(answer.status)\r\n\(head)\r\n".utf8) + answer.body
	}
}
