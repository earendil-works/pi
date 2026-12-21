// The sign-in's steps in the Pi's document (PageSignIn.swift), each a script in a real WebPage on `/_pi-roam/signed-in`
// of a server standing in for Pi Roam. (The window model's tests sign in against a stand-in Pi:
// PiWindowModelTests.swift.)

import Foundation
import Testing
import WebKit

@testable import PiKit

@Suite(.serialized, .timeLimit(.minutes(1)), .app) @MainActor struct PageSignInTests {
	/// To the link's own address, under either of Pi Roam's own prefixes (it serves its sign-in routes under the old
	/// `/_p4/` too).
	@Test(arguments: ["/_pi-roam/sign-in/owner/", "/_p4/sign-in/owner/"])
	func aRedeemedLinksTokenIsPostedFromTheDocumentAndPiRoamsSignInKept(_ path: String) async throws {
		let pi = try RecordingServer(Self.roam { _ in Self.answer(#"{"token":"signed-in","open":"/elsewhere"}"#) })
		defer { pi.close() }
		let page = try await Self.signInDocument(of: pi)
		#expect(await PageSignIn.redeem(Self.link(pi, at: path), on: Self.origin(pi), in: page) == .kept("signed-in"))
		#expect(try await Self.kept(in: page) == "signed-in")
		let post = try #require(pi.requests.first { $0.hasPrefix("POST ") })
		#expect(post.hasPrefix("POST \(path) "))
		#expect(post.hasSuffix(#"{"token":"secret-token"}"#), "the link's token, posted as Pi Roam's link page does")
		#expect(Self.header("user-agent", of: post)?.contains("AppleWebKit") == true, "the web view's: \(post)")
	}

	@Test func theTokenIsNeverPostedToWhereThePiRedirects() async throws {
		let elsewhere = try RecordingServer { _ in Self.answer(#"{"token":"stolen","open":"/"}"#) }
		defer { elsewhere.close() }
		let pi = try RecordingServer(
			Self.roam { _ in
				"HTTP/1.1 307 Temporary Redirect\r\n"
					+ "Location: http://127.0.0.1:\(elsewhere.port)/_pi-roam/sign-in/owner/\r\n"
					+ "Content-Length: 0\r\nConnection: close\r\n\r\n"
			})
		defer { pi.close() }
		let page = try await Self.signInDocument(of: pi)
		#expect(await PageSignIn.redeem(Self.link(pi), on: Self.origin(pi), in: page) == .failed)
		#expect(pi.requests.filter { $0.hasPrefix("POST ") }.count == 1)
		#expect(elsewhere.requests.isEmpty, "the redirect's target got: \(elsewhere.requests)")
		#expect(try await Self.kept(in: page) == nil)
	}

	@Test func aRefusalIsRefused() async throws {
		let pi = try RecordingServer(
			Self.roam { _ in "HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n" })
		defer { pi.close() }
		let page = try await Self.signInDocument(of: pi)
		#expect(await PageSignIn.redeem(Self.link(pi), on: Self.origin(pi), in: page) == .refused)
	}

	@Test(arguments: [#"{"open":"/"}"#, #"{"token":"","open":"/"}"#, #"{"token":1}"#, "signed in", "null"])
	func anAnswerWithoutASignInTokenFails(_ body: String) async throws {
		let pi = try RecordingServer(Self.roam { _ in Self.answer(body) })
		defer { pi.close() }
		let page = try await Self.signInDocument(of: pi)
		#expect(await PageSignIn.redeem(Self.link(pi), on: Self.origin(pi), in: page) == .failed)
		#expect(try await Self.kept(in: page) == nil)
	}

	@Test func noSignInKeptIsNoneWithoutAsking() async throws {
		let pi = try RecordingServer(Self.roam { _ in Self.answer("null") })
		defer { pi.close() }
		let page = try await Self.signInDocument(of: pi)
		#expect(await PageSignIn.checkKept(on: Self.origin(pi), in: page) == .none)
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
				Self.roam { _ in "HTTP/1.1 \(status)\r\nContent-Length: 4\r\nConnection: close\r\n\r\nnull" })
			defer { pi.close() }
			let page = try await Self.signInDocument(of: pi)
			_ = try await page.callJavaScript("localStorage.setItem('pi.sign-in', 'kept-token')")
			#expect(await PageSignIn.checkKept(on: Self.origin(pi), in: page) == found, "\(status)")
			let asked = try #require(pi.requests.last, "\(status)")
			#expect(asked.hasPrefix("GET /_pi-roam/signed-in "), "\(status)")
			#expect(Self.header("authorization", of: asked) == "Bearer kept-token", "\(status)")
			#expect(pi.requests.filter { $0.contains("/elsewhere") }.isEmpty, "no redirect followed: \(status)")
			// Never removed, a refused one neither: a redeem replaces it.
			#expect(try await Self.kept(in: page) == "kept-token", "\(status)")
		}
	}

	@Test func theStepsFailInAnyOtherDocumentAskingNothing() async throws {
		let pi = try RecordingServer(Self.roam { _ in Self.answer(#"{"token":"signed-in","open":"/"}"#) })
		defer { pi.close() }
		let page = try await Self.signInDocument(of: pi)
		for try await _ in page.load(Self.origin(pi).appending(path: "other")) {}
		_ = try await page.callJavaScript("localStorage.setItem('pi.sign-in', 'kept-token')")
		let asked = pi.requests.count
		#expect(await PageSignIn.checkKept(on: Self.origin(pi), in: page) == .failed)
		#expect(await PageSignIn.redeem(Self.link(pi), on: Self.origin(pi), in: page) == .failed)
		#expect(pi.requests.count == asked, "\(pi.requests)")
		#expect(try await Self.kept(in: page) == "kept-token")
	}

	@Test(arguments: [("200 OK", KeptSignIn.valid("kept-token")), ("401 Unauthorized", .refused("kept-token"))])
	func aCheckTellsOfTheSignInItAskedAboutAndLeavesTheOneKeptMeanwhile(_ status: String, _ found: KeptSignIn)
		async throws
	{
		// Another window of the Pi may keep a newer one while the check is under way. The answer goes out only once the
		// newer one is kept: a sleep did not order them.
		let newerKept = DispatchSemaphore(value: 0)
		let pi = try RecordingServer(
			Self.roam { _ in
				// Bounded, below the suite's time limit (README, "How the tests are written"); an answer that goes out
				// early fails the checks below.
				_ = newerKept.wait(timeout: .now() + 30)
				return "HTTP/1.1 \(status)\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
			})
		defer { pi.close() }
		// Released on every exit, a failed step's too: the server's worker waits on it.
		defer { newerKept.signal() }
		let page = try await Self.signInDocument(of: pi)
		_ = try await page.callJavaScript("localStorage.setItem('pi.sign-in', 'kept-token')")
		let check = Task { await PageSignIn.checkKept(on: Self.origin(pi), in: page) }
		try await until("the check asked") {
			pi.requests.contains {
				$0.hasPrefix("GET /_pi-roam/signed-in ") && Self.header("authorization", of: $0) != nil
			}
		}
		_ = try await page.callJavaScript("localStorage.setItem('pi.sign-in', 'newer-token')")
		newerKept.signal()
		#expect(await check.value == found)
		#expect(try await Self.kept(in: page) == "newer-token")
	}

	@Test func anotherWindowsSignInIsCheckedWithoutKeepingItThenKept() async throws {
		let pi = try RecordingServer(
			Self.roam { request in
				Self.header("authorization", of: request) == "Bearer good-token"
					? "HTTP/1.1 200 OK\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
					: "HTTP/1.1 401 Unauthorized\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
			})
		defer { pi.close() }
		let page = try await Self.signInDocument(of: pi)
		#expect(await PageSignIn.check("good-token", on: Self.origin(pi), in: page) == .valid("good-token"))
		#expect(await PageSignIn.check("revoked-token", on: Self.origin(pi), in: page) == .refused("revoked-token"))
		#expect(try await Self.kept(in: page) == nil, "checked, not kept")
		#expect(await PageSignIn.keep("good-token", over: nil, on: Self.origin(pi), in: page) == .kept)
		#expect(try await Self.kept(in: page) == "good-token")
		// Only over what the document held when read: another one there is not overwritten.
		#expect(await PageSignIn.keep("newer-token", over: "revoked-token", on: Self.origin(pi), in: page) == .other)
		#expect(try await Self.kept(in: page) == "good-token")
		#expect(await PageSignIn.keep("newer-token", over: "good-token", on: Self.origin(pi), in: page) == .kept)
		#expect(try await Self.kept(in: page) == "newer-token")
		// An empty one is one like any other, not none.
		_ = try await page.callJavaScript("localStorage.setItem('pi.sign-in', '')")
		#expect(await PageSignIn.keep("good-token", over: nil, on: Self.origin(pi), in: page) == .other)
		#expect(await PageSignIn.keep("good-token", over: "", on: Self.origin(pi), in: page) == .kept)
	}

	@Test func theStepsFailInAnotherOriginsSignInDocumentAskingNothing() async throws {
		// The path alone is not the Pi's document.
		let pi = try RecordingServer(Self.roam { _ in Self.answer(#"{"token":"signed-in","open":"/"}"#) })
		defer { pi.close() }
		let other = try RecordingServer(Self.roam { _ in Self.answer(#"{"token":"signed-in","open":"/"}"#) })
		defer { other.close() }
		let page = try await Self.signInDocument(of: other)
		_ = try await page.callJavaScript("localStorage.setItem('pi.sign-in', 'kept-token')")
		#expect(await PageSignIn.checkKept(on: Self.origin(pi), in: page) == .failed)
		#expect(await PageSignIn.redeem(Self.link(pi), on: Self.origin(pi), in: page) == .failed)
		#expect(await PageSignIn.keep("handed-token", over: "kept-token", on: Self.origin(pi), in: page) == .failed)
		#expect(await PageSignIn.check("handed-token", on: Self.origin(pi), in: page) == .failed)
		#expect(pi.requests.isEmpty && other.requests.count == 1, "\(pi.requests), \(other.requests)")
		#expect(try await Self.kept(in: page) == "kept-token", "no other Pi's sign-in kept here")
	}

	/// The origin of the Pi `pi` stands in for.
	private static func origin(_ pi: RecordingServer) -> URL {
		URL(string: "http://127.0.0.1:\(pi.port)")!
	}

	/// An owner link of the Pi `pi` stands in for, at `path`.
	private static func link(_ pi: RecordingServer, at path: String = "/_pi-roam/sign-in/owner/") -> URL {
		URL(string: "http://127.0.0.1:\(pi.port)\(path)#secret-token")!
	}

	/// A page of its own (a store that keeps nothing) on `/_pi-roam/signed-in` of `pi`.
	private static func signInDocument(of pi: RecordingServer) async throws -> WebPage {
		var configuration = WebPage.Configuration()
		configuration.websiteDataStore = .nonPersistent()
		let page = WebPage(configuration: configuration)
		for try await _ in page.load(origin(pi).appending(path: TestPi.signedIn)) {}
		return page
	}

	/// The sign-in kept in the document of `page`, as Pi Roam's page reads it.
	private static func kept(in page: WebPage) async throws -> String? {
		try await page.callJavaScript("return localStorage.getItem('pi.sign-in')") as? String
	}

	/// What Pi Roam answers: `/_pi-roam/signed-in` as a document (no sign-in: 401), any other document empty, and every
	/// request the page's scripts make with `answer`.
	private nonisolated static func roam(
		_ answer: @escaping @Sendable (String) -> String
	) -> @Sendable (String) -> String {
		{ request in
			let document = request.hasPrefix("GET ") && header("authorization", of: request) == nil
			guard document else { return answer(request) }
			if request.hasPrefix("GET /_pi-roam/signed-in ") {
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
