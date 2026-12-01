// The app's own sign-in (OwnerSignIn.swift): the owner link's token goes to the Pi's origin only. A Pi that answers the
// post with a redirect (307 keeps the method and the body) gets `unexpected`, and the redirect's target never receives
// the token, nor sets a cookie. (The model's tests sign in against a stand-in Pi: PiWindowModelTests.swift.)
import Darwin
import Foundation
import Testing
import WebKit
@testable import PiKit

@Suite @MainActor struct OwnerSignInTests {
	@Test func theTokenIsNeverPostedToWhereThePiRedirects() async throws {
		// Opus, review round 1.
		let elsewhere = try RecordingServer { _ in "HTTP/1.1 200 OK\r\nSet-Cookie: p3-x=stolen; Path=/\r\nContent-Length: 0\r\nConnection: close\r\n\r\n" }
		defer { elsewhere.close() }
		let pi = try RecordingServer { _ in
			"HTTP/1.1 307 Temporary Redirect\r\nLocation: http://127.0.0.1:\(elsewhere.port)/_p3/owner\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
		}
		defer { pi.close() }
		let origin = URL(string: "http://127.0.0.1:\(pi.port)")!
		let link = URL(string: "http://127.0.0.1:\(pi.port)/_p3/owner#secret-token")!
		let store = WKWebsiteDataStore.nonPersistent().httpCookieStore
		await #expect(throws: OwnerSignInError.unexpected) {
			try await redeemOwnerLink(of: PiConnection(origin: origin, ownerLink: link), into: store)
		}
		#expect(pi.requests.count == 1)
		#expect(elsewhere.requests.isEmpty, "the redirect's target got: \(elsewhere.requests)")
		#expect(await store.allCookies().isEmpty)
	}
}

/// A server on 127.0.0.1 that records each request's head and body and answers with `answer`, until `close`.
private final class RecordingServer: @unchecked Sendable {
	let port: Int
	private let lock = NSLock()
	private var received: [String] = []
	private var serving = true
	private let stopped = DispatchSemaphore(value: 0)

	/// The requests so far, each its head and body.
	var requests: [String] { lock.withLock { received } }

	init(_ answer: @escaping @Sendable (String) -> String) throws {
		let fd = Darwin.socket(AF_INET, SOCK_STREAM, 0)
		var address = sockaddr_in()
		address.sin_family = sa_family_t(AF_INET)
		address.sin_addr.s_addr = inet_addr("127.0.0.1")
		var size = socklen_t(MemoryLayout<sockaddr_in>.size)
		let bound = withUnsafeMutablePointer(to: &address) {
			$0.withMemoryRebound(to: sockaddr.self, capacity: 1) { bind(fd, $0, size) == 0 && getsockname(fd, $0, &size) == 0 }
		}
		guard bound, listen(fd, 4) == 0 else { throw POSIXError(.EADDRINUSE) }
		port = Int(UInt16(bigEndian: address.sin_port))
		Thread.detachNewThread { [self] in
			while lock.withLock({ serving }) {
				var listening = pollfd(fd: fd, events: Int16(POLLIN), revents: 0)
				guard poll(&listening, 1, 20) > 0 else { continue }
				let client = accept(fd, nil, nil)
				guard client >= 0 else { continue }
				let text = Self.request(from: client)
				lock.withLock { received.append(text) }
				let response = Array(answer(text).utf8)
				_ = response.withUnsafeBufferPointer { write(client, $0.baseAddress, $0.count) }
				Darwin.close(client)
			}
			Darwin.close(fd)
			stopped.signal()
		}
	}

	/// The request `client` sends: its head, then as much body as its `Content-Length` says.
	private static func request(from client: Int32) -> String {
		var data = Data()
		var byte: UInt8 = 0
		while !data.suffix(4).elementsEqual("\r\n\r\n".utf8), read(client, &byte, 1) == 1 { data.append(byte) }
		let length = String(decoding: data, as: UTF8.self).split(separator: "\r\n")
			.first { $0.lowercased().hasPrefix("content-length:") }
			.flatMap { Int($0.dropFirst("content-length:".count).trimmingCharacters(in: .whitespaces)) } ?? 0
		var body = [UInt8](repeating: 0, count: length)
		var got = 0
		while got < length {
			let n = read(client, &body[got], length - got)
			guard n > 0 else { break }
			got += n
		}
		data.append(contentsOf: body[0..<got])
		return String(decoding: data, as: UTF8.self)
	}

	/// Stops serving and closes the socket.
	func close() {
		lock.withLock { serving = false }
		stopped.wait()
	}
}
