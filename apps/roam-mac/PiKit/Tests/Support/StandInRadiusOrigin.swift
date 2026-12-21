// A stand-in Radius origin of a Pi (`https://<label>.rdtun.com` in life) on 127.0.0.1, as RadiusConnection.swift and
// the window meet it: `/__grant` (the grant's address, without its `path`) answers 204 with a fresh view cookie, with
// its `path` a redirect to it (as Radius's own); every other request needs a view cookie it gave and did not expire
// (`expire`), else it is sent to the gateway's `/pi/forward` with the path and query it asked for (on `localhost`:
// another origin on the same server, as the gateway is another than the Pi's). With a cookie it answers Pi Roam's own
// paths as Pi Roam does: `/_pi-roam/signed-in` 200 to a sign-in it gave as `Bearer`, 401 otherwise (a document too);
// the `radius` sign-in's post (`/_pi-roam/sign-in/radius/`) a fresh sign-in token; every other path the empty document,
// which records the sign-in it read at its start, as Pi Roam's page head reads it. The gateway's `/pi/forward` answers
// an empty document. It records the grants' requests (their paths and `Sec-Fetch-*` headers), the documents' paths and
// the forwards.

import Darwin
import Foundation
import Synchronization

@testable import PiKit

final class StandInRadiusOrigin: Sendable {
	let port: Int
	private let state = Mutex(State())
	private let listeners = DispatchGroup()

	/// What its threads and the test share.
	private struct State {
		var serving = true
		var cookies = 0
		var valid: Set<String> = []
		var signIns = 0
		var signedIn: Set<String> = []
		var grants: [String] = []
		var pages: [String] = []
		var forwards: [String] = []
		/// Whether grants are refused (500), as an origin whose Pi is offline might.
		var refusingGrants = false
	}

	/// The Pi's origin: `http://127.0.0.1:<port>`.
	var origin: URL { URL(string: "http://127.0.0.1:\(port)")! }

	/// A grant's address on it, for the path `path`, as `radius-open` answers it.
	func grant(path: String = "/") -> URL {
		var components = URLComponents(url: origin.appending(path: "__grant"), resolvingAgainstBaseURL: false)!
		components.queryItems = [URLQueryItem(name: "token", value: "g"), URLQueryItem(name: "path", value: path)]
		return components.url!
	}

	/// The answer of `radius-open` with a grant on it.
	var grantAnswer: String {
		TestPi.answered(#"{"kind":"grant","url":"\#(grant().absoluteString)"}"#)
	}

	/// The answer of `radius-pis` for the account `org` at `https://radius.example`, listing `pis` (each a server id and
	/// its status) as Pi Roam's Radius plugin does.
	static func listing(_ pis: [(server: String, status: String)]) -> String {
		let listed = pis.map { #"{"server":"\#($0.server)","status":"\#($0.status)","hostBridge":true}"# }
		return TestPi.answered(
			#"{"kind":"pis","gateway":"https://radius.example","organization":{"id":"org","name":"Org"},"#
				+ #""pis":[\#(listed.joined(separator: ","))]}"#)
	}

	/// The grants' requests so far, each its path and query, then its `Sec-Fetch-*` headers in order.
	var grants: [String] { state.withLock { $0.grants } }
	/// The paths of the documents and requests it answered with a cookie so far (the sign-in's post too).
	var pages: [String] { state.withLock { $0.pages } }
	/// The paths the gateway's `/pi/forward` was asked for so far.
	var forwards: [String] { state.withLock { $0.forwards } }
	/// The view cookies it gave so far.
	var cookies: Int { state.withLock { $0.cookies } }
	/// The sign-ins its `radius` sign-in gave so far.
	var signIns: Int { state.withLock { $0.signIns } }

	init() throws {
		let (fd, port) = try Loopback.listening()
		self.port = port
		listeners.enter()
		Loopback.accept(
			on: fd, while: { [self] in state.withLock { $0.serving } }, ended: { [listeners] in listeners.leave() },
			serve: { [self] head, client in Loopback.write(answer(head, client), to: client) })
	}

	/// Expires every view cookie it gave: a request with one is sent to `/pi/forward`.
	func expire() {
		state.withLock { $0.valid = [] }
	}

	/// Refuses grants from now on (`true`), or gives them again.
	func refuseGrants(_ refusing: Bool) {
		state.withLock { $0.refusingGrants = refusing }
	}

	/// Stops answering.
	func close() {
		state.withLock { $0.serving = false }
		if listeners.wait(timeout: .now() + 10) == .timedOut { print("the stand-in origin's listener did not stop") }
	}

	/// The answer to the request with `head` on `client`.
	private func answer(_ head: String, _ client: Int32) -> Data {
		let lines = head.split(separator: "\r\n")
		let target = String(lines.first?.split(separator: " ").dropFirst().first ?? "")
		let path = String(target.split(separator: "?", maxSplits: 1).first ?? "")
		let host = Self.header("host", in: lines) ?? ""
		if host.hasPrefix("localhost") {
			guard path == "/pi/forward" else { return Self.status(404) }
			let wanted = URLComponents(string: target)?.queryItems?.first { $0.name == "path" }?.value ?? ""
			state.withLock { $0.forwards.append(wanted) }
			return Self.document("<!doctype html><title>Radius</title>")
		}
		if path == "/__grant" { return grant(target, lines) }
		let cookie = Self.header("cookie", in: lines).flatMap(Self.viewCookie)
		guard let cookie, state.withLock({ $0.valid.contains(cookie) }) else {
			let forward =
				"http://localhost:\(port)/pi/forward?path="
				+ (target.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? "")
			return Data(
				"HTTP/1.1 302 Found\r\nLocation: \(forward)\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".utf8)
		}
		state.withLock { $0.pages.append(target) }
		if path == "/_pi-roam/sign-in/radius/", lines.first?.hasPrefix("POST ") == true {
			_ = Loopback.body(after: head, from: client)
			let token = state.withLock { state -> String in
				state.signIns += 1
				let token = "radius-sign-in-\(state.signIns)"
				state.signedIn.insert(token)
				return token
			}
			return Self.json(#"{"token":"\#(token)","open":"/"}"#)
		}
		if path == "/_pi-roam/signed-in" {
			let bearer = Self.header("authorization", in: lines).map { String($0.dropFirst("Bearer ".count)) }
			guard let bearer, state.withLock({ $0.signedIn.contains(bearer) }) else {
				return Self.status(401, "Unauthorized")
			}
			return Self.json("null")
		}
		return Self.document(
			#"<!doctype html><title>Pi</title><script>window.signInAtStart = localStorage.getItem("pi.sign-in");"#
				+ "</script><div id=root></div>")
	}

	/// The grant's answer: 204 with a fresh view cookie, or a redirect to its `path` with one.
	private func grant(_ target: String, _ lines: [Substring]) -> Data {
		let fetch = ["sec-fetch-mode", "sec-fetch-dest", "sec-fetch-site"].map { Self.header($0, in: lines) ?? "-" }
		let (refusing, cookie) = state.withLock { state -> (Bool, String) in
			state.grants.append(([target] + fetch).joined(separator: " "))
			guard !state.refusingGrants else { return (true, "") }
			state.cookies += 1
			let cookie = "view-\(state.cookies)"
			state.valid.insert(cookie)
			return (false, cookie)
		}
		if refusing { return Self.status(500) }
		let setCookie = "Set-Cookie: rdtun_view=\(cookie); Path=/; HttpOnly; SameSite=Lax\r\n"
		if let path = URLComponents(string: target)?.queryItems?.first(where: { $0.name == "path" })?.value {
			return Data(
				("HTTP/1.1 302 Found\r\nLocation: \(path)\r\n\(setCookie)Content-Length: 0\r\nConnection: close\r\n\r\n")
					.utf8)
		}
		return Data("HTTP/1.1 204 No Content\r\n\(setCookie)Connection: close\r\n\r\n".utf8)
	}

	/// The value of the header `name` (lowercase) among `lines`, if any.
	private static func header(_ name: String, in lines: [Substring]) -> String? {
		lines.first { $0.lowercased().hasPrefix(name + ":") }.map {
			$0.dropFirst(name.count + 1).trimmingCharacters(in: .whitespaces)
		}
	}

	/// The view cookie in a `Cookie` header's `value`, if any.
	private static func viewCookie(_ value: String) -> String? {
		value.split(separator: ";").map { $0.trimmingCharacters(in: .whitespaces) }
			.first { $0.hasPrefix("rdtun_view=") }.map { String($0.dropFirst("rdtun_view=".count)) }
	}

	/// An answer with `status` and the text `body`.
	private static func status(_ status: Int, _ body: String = "") -> Data {
		Data(
			"HTTP/1.1 \(status) Status\r\nContent-Type: text/plain\r\nContent-Length: \(body.utf8.count)\r\nConnection: close\r\n\r\n\(body)"
				.utf8)
	}

	/// An answer with the JSON `body`.
	private static func json(_ body: String) -> Data {
		Data(
			("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nCache-Control: no-store\r\n"
				+ "Content-Length: \(body.utf8.count)\r\nConnection: close\r\n\r\n\(body)").utf8)
	}

	/// An answer with the HTML `body`.
	private static func document(_ body: String) -> Data {
		Data(
			("HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\n"
				+ "Content-Length: \(body.utf8.count)\r\nConnection: close\r\n\r\n\(body)").utf8)
	}
}
