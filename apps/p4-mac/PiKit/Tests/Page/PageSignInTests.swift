// The sign-in's steps in the Pi's document (PageSignIn.swift), each a script in a real WebPage on `/_p4/signed-in` of a
// server standing in for p4: `redeem` posts the owner link's token from that document, with the web view's own user
// agent, and keeps the sign-in token p4 answers with where p4's page reads it; a Pi that answers the post with a
// redirect (307 keeps the method and the body) gets `failed`, and the redirect's target never receives the token; a 403
// is `refused`; an answer without a sign-in token is `failed`. `check` finds no sign-in kept without asking, asks
// `/_p4/signed-in` with the kept one as `Bearer`, which a 200 makes `valid` (with the one it asked about), a 401
// `refused` and anything else `failed`, removing none, also when another one was kept meanwhile; another window's
// sign-in is checked without being kept, and kept only over the one the document held when read. All fail in any other
// document, also another origin's `/_p4/signed-in`, asking nothing. (The model's tests sign in against a stand-in Pi:
// PiWindowModelTests.swift.)

import AppKit
import Darwin
import Foundation
import Testing
import WebKit

@testable import PiKit

@Suite(.serialized, .timeLimit(.minutes(1))) @MainActor struct PageSignInTests {
	@Test func aRedeemedLinksTokenIsPostedFromTheDocumentAndP4sSignInKept() async throws {
		let pi = try RecordingServer(Self.p4 { _ in Self.answer(#"{"token":"signed-in","open":"/elsewhere"}"#) })
		defer { pi.close() }
		let page = try await Self.signInDocument(of: pi)
		#expect(await redeem(Self.link(pi), on: Self.origin(pi), in: page) == .kept("signed-in"))
		#expect(try await Self.kept(in: page) == "signed-in")
		let post = try #require(pi.requests.first { $0.hasPrefix("POST ") })
		#expect(post.hasPrefix("POST /_p4/sign-in/owner/ "))
		#expect(post.hasSuffix(#"{"token":"secret-token"}"#), "the link's token, posted as p4's link page does")
		#expect(Self.header("user-agent", of: post)?.contains("AppleWebKit") == true, "the web view's: \(post)")
	}

	@Test func theTokenIsNeverPostedToWhereThePiRedirects() async throws {
		// Opus, review round 1.
		let elsewhere = try RecordingServer { _ in Self.answer(#"{"token":"stolen","open":"/"}"#) }
		defer { elsewhere.close() }
		let pi = try RecordingServer(
			Self.p4 { _ in
				"HTTP/1.1 307 Temporary Redirect\r\nLocation: http://127.0.0.1:\(elsewhere.port)/_p4/sign-in/owner/\r\n"
					+ "Content-Length: 0\r\nConnection: close\r\n\r\n"
			})
		defer { pi.close() }
		let page = try await Self.signInDocument(of: pi)
		#expect(await redeem(Self.link(pi), on: Self.origin(pi), in: page) == .failed)
		#expect(pi.requests.filter { $0.hasPrefix("POST ") }.count == 1)
		#expect(elsewhere.requests.isEmpty, "the redirect's target got: \(elsewhere.requests)")
		#expect(try await Self.kept(in: page) == nil)
	}

	@Test func aRefusalIsRefused() async throws {
		let pi = try RecordingServer(
			Self.p4 { _ in "HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n" })
		defer { pi.close() }
		let page = try await Self.signInDocument(of: pi)
		#expect(await redeem(Self.link(pi), on: Self.origin(pi), in: page) == .refused)
	}

	@Test(arguments: [#"{"open":"/"}"#, #"{"token":"","open":"/"}"#, #"{"token":1}"#, "signed in", "null"])
	func anAnswerWithoutASignInTokenFails(_ body: String) async throws {
		let pi = try RecordingServer(Self.p4 { _ in Self.answer(body) })
		defer { pi.close() }
		let page = try await Self.signInDocument(of: pi)
		#expect(await redeem(Self.link(pi), on: Self.origin(pi), in: page) == .failed)
		#expect(try await Self.kept(in: page) == nil)
	}

	@Test func noSignInKeptIsNoneWithoutAsking() async throws {
		let pi = try RecordingServer(Self.p4 { _ in Self.answer("null") })
		defer { pi.close() }
		let page = try await Self.signInDocument(of: pi)
		#expect(await checkKeptSignIn(on: Self.origin(pi), in: page) == .none)
		#expect(pi.requests.count == 1, "the document's load only: \(pi.requests)")
	}

	@Test func theKeptSignInIsAskedAsBearerAndA200IsValidA401RefusedAnythingElseFailed() async throws {
		let cases: [(status: String, found: KeptSignIn)] = [
			("200 OK", .valid("kept-token")), ("401 Unauthorized", .refused("kept-token")),
			("500 Internal Server Error", .failed),
			("302 Found\r\nLocation: /elsewhere", .failed),
		]
		for (status, found) in cases {
			let pi = try RecordingServer(
				Self.p4 { _ in "HTTP/1.1 \(status)\r\nContent-Length: 4\r\nConnection: close\r\n\r\nnull" })
			defer { pi.close() }
			let page = try await Self.signInDocument(of: pi)
			_ = try await page.callJavaScript("localStorage.setItem('pi.sign-in', 'kept-token')")
			#expect(await checkKeptSignIn(on: Self.origin(pi), in: page) == found, "\(status)")
			let asked = try #require(pi.requests.last, "\(status)")
			#expect(asked.hasPrefix("GET /_p4/signed-in "), "\(status)")
			#expect(Self.header("authorization", of: asked) == "Bearer kept-token", "\(status)")
			#expect(pi.requests.filter { $0.contains("/elsewhere") }.isEmpty, "no redirect followed: \(status)")
			// Never removed, a refused one neither (Astra, review round 40): a redeem replaces it.
			#expect(try await Self.kept(in: page) == "kept-token", "\(status)")
		}
	}

	@Test func theStepsFailInAnyOtherDocumentAskingNothing() async throws {
		let pi = try RecordingServer(Self.p4 { _ in Self.answer(#"{"token":"signed-in","open":"/"}"#) })
		defer { pi.close() }
		let page = try await Self.signInDocument(of: pi)
		for try await _ in page.load(Self.origin(pi).appending(path: "other")) {}
		_ = try await page.callJavaScript("localStorage.setItem('pi.sign-in', 'kept-token')")
		let asked = pi.requests.count
		#expect(await checkKeptSignIn(on: Self.origin(pi), in: page) == .failed)
		#expect(await redeem(Self.link(pi), on: Self.origin(pi), in: page) == .failed)
		#expect(pi.requests.count == asked, "\(pi.requests)")
		#expect(try await Self.kept(in: page) == "kept-token")
	}

	@Test(arguments: [("200 OK", KeptSignIn.valid("kept-token")), ("401 Unauthorized", .refused("kept-token"))])
	func aCheckTellsOfTheSignInItAskedAboutAndLeavesTheOneKeptMeanwhile(_ status: String, _ found: KeptSignIn)
		async throws
	{
		// Astra, review rounds 37 to 40: another window of the Pi may keep a newer one while the check is under way.
		// The answer goes out only once the newer one is kept (Astra, review round 38: a sleep did not order them).
		let newerKept = DispatchSemaphore(value: 0)
		let pi = try RecordingServer(
			Self.p4 { _ in
				// Bounded, below the suite's time limit (README, "How the tests are written"); an answer that goes out
				// early fails the checks below.
				_ = newerKept.wait(timeout: .now() + 30)
				return "HTTP/1.1 \(status)\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
			})
		defer { pi.close() }
		// Released on every exit, a failed step's too: the server's worker waits on it (Astra, review round 39).
		defer { newerKept.signal() }
		let page = try await Self.signInDocument(of: pi)
		_ = try await page.callJavaScript("localStorage.setItem('pi.sign-in', 'kept-token')")
		let check = Task { await checkKeptSignIn(on: Self.origin(pi), in: page) }
		try await until("the check asked") {
			pi.requests.contains { $0.hasPrefix("GET /_p4/signed-in ") && Self.header("authorization", of: $0) != nil }
		}
		_ = try await page.callJavaScript("localStorage.setItem('pi.sign-in', 'newer-token')")
		newerKept.signal()
		#expect(await check.value == found)
		#expect(try await Self.kept(in: page) == "newer-token")
	}

	@Test func anotherWindowsSignInIsCheckedWithoutKeepingItThenKept() async throws {
		let pi = try RecordingServer(
			Self.p4 { request in
				Self.header("authorization", of: request) == "Bearer good-token"
					? "HTTP/1.1 200 OK\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
					: "HTTP/1.1 401 Unauthorized\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
			})
		defer { pi.close() }
		let page = try await Self.signInDocument(of: pi)
		#expect(await checkSignIn("good-token", on: Self.origin(pi), in: page) == .valid("good-token"))
		#expect(await checkSignIn("revoked-token", on: Self.origin(pi), in: page) == .refused("revoked-token"))
		#expect(try await Self.kept(in: page) == nil, "checked, not kept")
		#expect(await keep("good-token", over: nil, on: Self.origin(pi), in: page) == .kept)
		#expect(try await Self.kept(in: page) == "good-token")
		// Only over what the document held when read (Astra, review round 41): another one there is not overwritten.
		#expect(await keep("newer-token", over: "revoked-token", on: Self.origin(pi), in: page) == .other)
		#expect(try await Self.kept(in: page) == "good-token")
		#expect(await keep("newer-token", over: "good-token", on: Self.origin(pi), in: page) == .kept)
		#expect(try await Self.kept(in: page) == "newer-token")
		// An empty one is one like any other, not none (Astra, review round 42).
		_ = try await page.callJavaScript("localStorage.setItem('pi.sign-in', '')")
		#expect(await keep("good-token", over: nil, on: Self.origin(pi), in: page) == .other)
		#expect(await keep("good-token", over: "", on: Self.origin(pi), in: page) == .kept)
	}

	@Test func theStepsFailInAnotherOriginsSignInDocumentAskingNothing() async throws {
		// Astra, review round 37: the path alone is not the Pi's document.
		let pi = try RecordingServer(Self.p4 { _ in Self.answer(#"{"token":"signed-in","open":"/"}"#) })
		defer { pi.close() }
		let other = try RecordingServer(Self.p4 { _ in Self.answer(#"{"token":"signed-in","open":"/"}"#) })
		defer { other.close() }
		let page = try await Self.signInDocument(of: other)
		_ = try await page.callJavaScript("localStorage.setItem('pi.sign-in', 'kept-token')")
		#expect(await checkKeptSignIn(on: Self.origin(pi), in: page) == .failed)
		#expect(await redeem(Self.link(pi), on: Self.origin(pi), in: page) == .failed)
		#expect(await keep("handed-token", over: "kept-token", on: Self.origin(pi), in: page) == .failed)
		#expect(await checkSignIn("handed-token", on: Self.origin(pi), in: page) == .failed)
		#expect(pi.requests.isEmpty && other.requests.count == 1, "\(pi.requests), \(other.requests)")
		#expect(try await Self.kept(in: page) == "kept-token", "no other Pi's sign-in kept here")
	}

	/// The origin of the Pi `pi` stands in for.
	private static func origin(_ pi: RecordingServer) -> URL {
		URL(string: "http://127.0.0.1:\(pi.port)")!
	}

	/// An owner link of the Pi `pi` stands in for.
	private static func link(_ pi: RecordingServer) -> URL {
		URL(string: "http://127.0.0.1:\(pi.port)/_p4/sign-in/owner/#secret-token")!
	}

	/// A page of its own (a store that keeps nothing) on `/_p4/signed-in` of `pi`.
	private static func signInDocument(of pi: RecordingServer) async throws -> WebPage {
		_ = NSApplication.shared
		var configuration = WebPage.Configuration()
		configuration.websiteDataStore = .nonPersistent()
		let page = WebPage(configuration: configuration)
		for try await _ in page.load(origin(pi).appending(path: TestPi.signedIn)) {}
		return page
	}

	/// The sign-in kept in the document of `page`, as p4's page reads it.
	private static func kept(in page: WebPage) async throws -> String? {
		try await page.callJavaScript("return localStorage.getItem('pi.sign-in')") as? String
	}

	/// What p4 answers: `/_p4/signed-in` as a document (no sign-in: 401), any other document empty, and every
	/// request the page's scripts make with `answer`.
	private nonisolated static func p4(_ answer: @escaping @Sendable (String) -> String) -> @Sendable (String) -> String
	{
		{ request in
			let document = request.hasPrefix("GET ") && header("authorization", of: request) == nil
			guard document else { return answer(request) }
			if request.hasPrefix("GET /_p4/signed-in ") {
				return
					"HTTP/1.1 401 Unauthorized\r\nContent-Type: text/plain\r\n"
					+ "Content-Length: 12\r\nConnection: close\r\n\r\nUnauthorized"
			}
			let body = "<!doctype html><title>Pi</title>"
			return
				"HTTP/1.1 200 OK\r\nContent-Type: text/html\r\n"
				+ "Content-Length: \(body.utf8.count)\r\nConnection: close\r\n\r\n\(body)"
		}
	}

	/// The value of the header `name` in `request`, if any.
	private nonisolated static func header(_ name: String, of request: String) -> String? {
		let head = request.components(separatedBy: "\r\n\r\n")[0]
		let line = head.split(separator: "\r\n").first { $0.lowercased().hasPrefix(name + ":") }
		return line.map { $0.dropFirst(name.count + 1).trimmingCharacters(in: .whitespaces) }
	}

	/// A 200 with the JSON `body`.
	private nonisolated static func answer(_ body: String) -> String {
		"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n"
			+ "Content-Length: \(body.utf8.count)\r\nConnection: close\r\n\r\n\(body)"
	}
}

/// A server on 127.0.0.1 that records each request's head and body and answers with `answer`, until `close`; one
/// thread per connection (WebKit opens connections it sends nothing on: preconnects), and an empty one is not recorded.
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
		guard fd >= 0 else { throw POSIXError(POSIXErrorCode(rawValue: errno) ?? .EIO) }
		var address = sockaddr_in()
		address.sin_family = sa_family_t(AF_INET)
		address.sin_addr.s_addr = inet_addr("127.0.0.1")
		var size = socklen_t(MemoryLayout<sockaddr_in>.size)
		let bound = withUnsafeMutablePointer(to: &address) {
			$0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
				bind(fd, $0, size) == 0 && getsockname(fd, $0, &size) == 0
			}
		}
		guard bound, listen(fd, 4) == 0 else {
			let code = POSIXErrorCode(rawValue: errno) ?? .EIO
			Darwin.close(fd)
			throw POSIXError(code)
		}
		port = Int(UInt16(bigEndian: address.sin_port))
		Thread.detachNewThread { [self] in
			while lock.withLock({ serving }) {
				var listening = pollfd(fd: fd, events: Int16(POLLIN), revents: 0)
				guard poll(&listening, 1, 20) > 0 else { continue }
				let client = accept(fd, nil, nil)
				guard client >= 0 else { continue }
				// A write to a connection WebKit dropped meanwhile fails instead of raising SIGPIPE, which would end
				// the whole test process (TestPi sets the same).
				var noSignal: Int32 = 1
				setsockopt(client, SOL_SOCKET, SO_NOSIGPIPE, &noSignal, socklen_t(MemoryLayout<Int32>.size))
				Thread.detachNewThread { [self] in
					defer { Darwin.close(client) }
					let text = Self.request(from: client)
					guard !text.isEmpty else { return }
					lock.withLock { received.append(text) }
					let response = Array(answer(text).utf8)
					_ = response.withUnsafeBufferPointer { write(client, $0.baseAddress, $0.count) }
				}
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
		let length =
			String(decoding: data, as: UTF8.self).split(separator: "\r\n")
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
		// A wait that blocks a thread has a deadline of its own (README, "How the tests are written").
		if stopped.wait(timeout: .now() + 10) == .timedOut { Issue.record("the recording server did not stop") }
	}
}
