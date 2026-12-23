import Foundation
import Testing

@testable import RemotePis

@Suite("The sign-in's way back", .timeLimit(.minutes(1)))
struct OAuthLoopbackTests {
	private static let after = URL(string: "pi-roam-ios-prototype://signed-in")!

	private func ask(_ loopback: OAuthLoopback, _ query: String) async throws -> Wire.Answer {
		let url = URL(string: loopback.redirect.absoluteString + "?" + query)!
		return try await Wire.send(URLRequest(url: url), to: url)
	}

	@Test("the sign-in's own answer sends the browser to the app and gives the code; any other changes nothing")
	func answers() async throws {
		let loopback = try await OAuthLoopback.start(state: "s", after: Self.after)
		#expect(loopback.redirect.port != nil && loopback.redirect.host() == "127.0.0.1")
		#expect(try await ask(loopback, "code=x&state=other").status == 400)
		#expect(try await ask(loopback, "code=x").status == 400)
		let answer = try await ask(loopback, "code=x&state=s")
		#expect(answer.status == 302 && answer.headers["location"] == Self.after.absoluteString)
		#expect(try await loopback.code() == "x")
		loopback.stop()
	}

	@Test("the browser's request line can arrive in parts")
	func splitRequest() async throws {
		let loopback = try await OAuthLoopback.start(state: "s", after: Self.after)
		defer { loopback.stop() }
		let client = socket(AF_INET, SOCK_STREAM, 0)
		defer { close(client) }
		var address = sockaddr_in()
		address.sin_family = sa_family_t(AF_INET)
		address.sin_port = in_port_t(loopback.redirect.port!).bigEndian
		address.sin_addr.s_addr = inet_addr("127.0.0.1")
		let connected = withUnsafePointer(to: &address) {
			$0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
				connect(client, $0, socklen_t(MemoryLayout<sockaddr_in>.size))
			}
		}
		try #require(connected == 0)
		func writePart(_ text: String) throws {
			let written = text.withCString { write(client, $0, text.utf8.count) }
			try #require(written == text.utf8.count)
		}
		try writePart("GET /oauth/callback?state=s&code=par")
		var descriptor = pollfd(fd: client, events: Int16(POLLIN), revents: 0)
		let early = poll(&descriptor, 1, 200)
		try #require(early == 0)
		try writePart("ts HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n")
		#expect(try await loopback.code() == "parts")
	}

	@Test("the app away: no answer; back: the same address answers again, each time")
	func away() async throws {
		let loopback = try await OAuthLoopback.start(state: "s", after: Self.after)
		for _ in 0..<3 {
			loopback.pause()
			await #expect(throws: RemoteFailure.unreachable(host: "127.0.0.1")) {
				_ = try await ask(loopback, "code=x&state=other")
			}
			await loopback.resume()
			#expect(try await ask(loopback, "code=x&state=other").status == 400)
		}
		// iOS may close the listener without telling the app, so `resume()` replaces one that still seems to listen.
		await loopback.resume()
		#expect(try await ask(loopback, "code=late&state=s").status == 302)
		#expect(try await loopback.code() == "late")
		loopback.stop()
	}

	@Test("the port taken meanwhile ends the sign-in")
	func taken() async throws {
		let loopback = try await OAuthLoopback.start(state: "s", after: Self.after)
		loopback.pause()
		let thief = socket(AF_INET, SOCK_STREAM, 0)
		defer { close(thief) }
		var address = sockaddr_in()
		address.sin_family = sa_family_t(AF_INET)
		address.sin_port = in_port_t(loopback.redirect.port!).bigEndian
		address.sin_addr.s_addr = inet_addr("127.0.0.1")
		var bound: Int32 = -1
		while bound != 0 {
			bound = withUnsafePointer(to: &address) {
				$0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
					bind(thief, $0, socklen_t(MemoryLayout<sockaddr_in>.size))
				}
			}
			if bound != 0 { try await Task.sleep(for: .milliseconds(20)) }
		}
		listen(thief, 1)
		await loopback.resume()
		await #expect(throws: RemoteFailure.callbackLost) { _ = try await loopback.code() }
		loopback.stop()
	}
}
