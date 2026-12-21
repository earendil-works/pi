// A stand-in Pi for the model's tests: the command channel (a HeldSocket answering a running Pi and a fresh owner link
// on its port, which uses up the one before) and a server on 127.0.0.1. It takes the owner link's post as Pi Roam does
// (a sign-in token for the current link's, a 403 for any other), answers `/_pi-roam/signed-in` as Pi Roam does (200 to
// a sign-in it gave and did not revoke, as `Bearer`; 401 otherwise, a document without one too), and answers every
// other request with an empty document, as a Pi Roam server whose page has not rendered yet would look to the app,
// which records the sign-in it read at its start (`window.signInAtStart`, as Pi Roam's page head reads it); and
// (`/cut`: the start of one, then the connection reset; `/cut-once`: so the first time, then the empty document;
// `/stall`: the start of one, never the rest; `/garbled`: the start of one, then what is no HTTP; `/redirect-loop`: a
// redirect to itself; `/alert`: a document that alerts as it starts; `/attachment`: a file to save, `report.txt`;
// `/binary`: bytes no browser shows; `/download-link`: a document that clicks a link to its own `/attachment` with
// `download` as it starts), recording each document's path and each sign-in it was asked about. Its answers can be held
// back (`hold`, all but the sign-in's document, to keep a navigation provisional; `holdSignInDocument`, that one alone;
// `holdRedeems`, the owner links' posts, the first ones let through by `letRedeemsThrough`; `holdChecks`, a sign-in's
// checks; `holdOwnerLinks`, the channel's owner links), its pages made unreachable (`resetPages`, all but the sign-in's
// document), and its status said as a starting Pi's (`answerStarting`, which answers its commands so too). Its channel
// answers other server commands, as the Radius plugin's, with what the test gives (`answer(_:with:)`), else as Pi Roam
// answers a command it does not have (`unknown`). Once it acts as a Pi with the Radius plugin (`actAsRadiusPi`), it
// answers the sign-in's commands as the plugin does: `radius-status` its sign-in, signed out until the test signs it in
// (`approveRadiusSignIn`), as Radius would; `radius-logout` signed out.

import AppKit
import Darwin
import Foundation
import Synchronization
import Testing
import WebKit

@testable import PiKit

final class TestPi: Sendable {
	let channel: HeldSocket
	let port: Int
	private let state = Mutex(State())
	private let links: Links
	/// What its command channel answers.
	private let answers: ChannelAnswers
	/// Its listeners, until each stopped.
	private let listeners = DispatchGroup()

	/// What its servers and the test share.
	private struct State {
		var serving = true
		var holding = false
		var holdingSignInDocument = false
		var holdingRedeems = false
		/// How many posts get through while redeems are held.
		var redeemsThrough = 0
		var redeemPosts = 0
		/// The sign-in whose checks are held back, if any.
		var heldCheck: String?
		var resetting = false
		var revoked: Set<String> = []
		var asked: [String] = []
		var pageRequests: [String] = []
		/// Whether `/cut-once` was cut.
		var cutOnce = false
	}

	/// Pi Roam's page that checks a sign-in (Pi Roam's `SIGNED_IN_PATH`), as Pi Roam names it: not the app's constant.
	static let signedIn = "/_pi-roam/signed-in"

	/// The data directory the app is given.
	var dataDirectory: URL { channel.directory }

	/// A stand-in Pi whose pages are the empty document.
	init() throws {
		let (fd, port) = try Loopback.listening()
		self.port = port
		let answers = ChannelAnswers(port: port)
		self.answers = answers
		// Tokens apart from other Pis': a sign-in says which Pi gave it.
		let links = Links(prefix: "pi\(port)-")
		self.links = links
		do {
			channel = try HeldSocket { request in
				let silenced = answers.silent.withLock { left in
					guard left > 0 else { return false }
					left -= 1
					return true
				}
				// Nil keeps the connection open, unanswered.
				guard !silenced else { return nil }
				let port = answers.port.withLock { $0 }
				guard request != #"{"kind":"status"}"# else {
					if answers.starting.withLock({ $0 }) { return #"{"kind":"starting","pid":4242,"workers":[]}"# }
					return
						#"{"kind":"running","pid":4242,"workers":[],"port":\#(port),"version":"0.0.1","startedAt":1,"failing":[]}"#
				}
				// A command asked while the plugins load is answered with the status, as Pi Roam does.
				if answers.starting.withLock({ $0 }) { return #"{"kind":"starting","pid":4242,"workers":[]}"# }
				let name = TestPi.commandName(request)
				if let name, let radius = answers.radiusAnswer(to: name) { return radius }
				if name != "owner-link" {
					return answers.commands.withLock { $0[name ?? ""] }
						?? #"{"kind":"unknown","name":"\#(name ?? "")"}"#
				}
				while answers.holdingLinks.withLock({ $0 }) { usleep(10_000) }
				let link = "http://127.0.0.1:\(port)/_pi-roam/sign-in/owner/#\(links.next())"
				return #"{"kind":"answer","value":"\#(link)"}"#
			}
		} catch {
			// The page's socket listens already: no listener takes it over yet.
			Darwin.close(fd)
			throw error
		}
		accept(on: fd)
	}

	/// Has the Pi's status say it is starting (`on`), or running again.
	func answerStarting(_ on: Bool) {
		answers.starting.withLock { $0 = on }
	}

	/// Has the channel answer the server command `name` with the line `answer` (none: as a command Pi Roam does not
	/// have).
	func answer(_ name: String, with answer: String?) {
		answers.commands.withLock { $0[name] = answer }
	}

	/// Acts as a Pi with the Radius plugin, signed out: it answers the sign-in's commands as the plugin does.
	func actAsRadiusPi() {
		answers.radius.withLock { $0 = .signedOut }
	}

	/// Radius approved a sign-in: the Pi is signed in to `organization`.
	func approveRadiusSignIn(organization: String = "Earendil") {
		answers.radius.withLock { $0 = .signedIn(organization: organization) }
	}

	/// How many sign-outs were asked for (`radius-logout`).
	var radiusLogouts: Int { answers.radiusLogouts.withLock { $0 } }

	/// The answer of a command that answered `value` (a JSON value).
	static func answered(_ value: String) -> String {
		#"{"kind":"answer","value":\#(value)}"#
	}

	/// The name of the command `request` (a line on the channel) runs, if it runs one.
	private static func commandName(_ request: String) -> String? {
		let object = try? JSONSerialization.jsonObject(with: Data(request.utf8)) as? [String: Any]
		return object?["name"] as? String
	}

	/// Has the Pi also listen on another port, which its channel names from now on, as a Pi started again with the
	/// same data directory; the origin there.
	func listenOnAnotherPort() throws -> URL {
		let (fd, port) = try Loopback.listening()
		answers.port.withLock { $0 = port }
		accept(on: fd)
		return URL(string: "http://127.0.0.1:\(port)")!
	}

	/// Answers the connections `fd` accepts until the server stops, then closes it.
	private func accept(on fd: Int32) {
		listeners.enter()
		Loopback.accept(
			on: fd, while: { [self] in isServing }, ended: { [listeners] in listeners.leave() },
			serve: { [self] head, client in serve(head, client) })
	}

	private var isServing: Bool { state.withLock { $0.serving } }

	/// Answers one connection, given its request's head: waits while answers are held, writes the empty document.
	///
	/// A held answer's wait gives up when the server stops.
	private func serve(_ head: String, _ client: Int32) {
		let response: Data
		if head.hasPrefix("POST /_pi-roam/sign-in/owner/ ") {
			let post = state.withLock { state in
				state.redeemPosts += 1
				return state.redeemPosts
			}
			while state.withLock({ $0.holdingRedeems && post > $0.redeemsThrough && $0.serving }) { usleep(10_000) }
			response = Data(signIn(head, client).utf8)
		} else if head.hasPrefix("GET \(Self.signedIn) "), let bearer = Self.bearer(in: head) {
			state.withLock { $0.asked.append(bearer) }
			while state.withLock({ $0.heldCheck == bearer && $0.serving }) { usleep(10_000) }
			response = Data(checked(bearer).utf8)
		} else {
			let path = String(head.split(separator: " ").dropFirst().first ?? "")
			state.withLock { $0.pageRequests.append(path) }
			if path != Self.signedIn, state.withLock({ $0.resetting }) {
				resetConnection(client)
				return
			}
			while state.withLock({ (path == Self.signedIn ? $0.holdingSignInDocument : $0.holding) && $0.serving }) {
				usleep(10_000)
			}
			// The one cut of `/cut-once` claimed at once: requests come on threads of their own.
			let firstCut =
				path == "/cut-once"
				&& state.withLock { state -> Bool in
					defer { state.cutOnce = true }
					return !state.cutOnce
				}
			if path == "/cut" || path == "/stall" || firstCut {
				start(client, reset: path != "/stall")
				return
			}
			if path == "/garbled" {
				// The start of a document in a chunk, enough to commit, then a chunk that is none.
				let start = "<!doctype html><title>Pi</title><div id=root></div>" + String(repeating: " ", count: 8192)
				let head = "HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nTransfer-Encoding: chunked\r\n\r\n"
				let chunk = String(start.utf8.count, radix: 16) + "\r\n" + start + "\r\n"
				Loopback.write(Data((head + chunk).utf8), to: client)
				usleep(500_000)
				let garbage = "zz-not-a-chunk\r\n\r\n"
				Loopback.write(Data(garbage.utf8), to: client)
				return
			}
			if path == Self.signedIn {
				let body = "Unauthorized"
				response = Data(
					("HTTP/1.1 401 Unauthorized\r\nContent-Type: text/plain; charset=utf-8\r\n"
						+ "Content-Length: \(body.utf8.count)\r\nConnection: close\r\n\r\n\(body)")
						.utf8)
			} else if path == "/redirect-loop" {
				response = Data(
					"HTTP/1.1 302 Found\r\nLocation: /redirect-loop\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
						.utf8)
			} else if path == "/attachment" {
				let body = Data("the report".utf8)
				let head =
					"HTTP/1.1 200 OK\r\nContent-Type: text/plain; charset=utf-8\r\n"
					+ "Content-Disposition: attachment; filename=\"report.txt\"\r\n"
					+ "Content-Length: \(body.count)\r\nConnection: close\r\n\r\n"
				response = Data(head.utf8) + body
			} else if path == "/binary" {
				response = Self.ok("application/octet-stream", Data([0, 1, 2, 3]))
			} else if path == "/download-link" {
				response = Self.ok(
					"text/html",
					Data(
						#"<!doctype html><a download href="/attachment">x</a><script>document.querySelector('a').click()</script>"#
							.utf8))
			} else if path == "/alert" {
				response = Self.ok(
					"text/html",
					Data("<!doctype html><title>Frame</title><script>alert('from the frame')</script>".utf8))
			} else {
				response = Self.ok("text/html", Data(Self.emptyDocument.utf8))
			}
		}
		Loopback.write(response, to: client)
	}

	/// Answers with the start of a document, enough for it to commit, never the rest: after half a second it resets the
	/// connection (`reset`), or it waits until the client closes it or the server stops.
	private func start(_ client: Int32, reset: Bool) {
		let start = "<!doctype html><title>Pi</title><div id=root></div>" + String(repeating: " ", count: 8192)
		let head = "HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: \(start.utf8.count + 100_000)\r\n\r\n"
		Loopback.write(Data((head + start).utf8), to: client)
		guard reset else {
			var byte: UInt8 = 0
			while isServing {
				var entry = pollfd(fd: client, events: Int16(POLLIN), revents: 0)
				if poll(&entry, 1, 20) > 0, read(client, &byte, 1) <= 0 { return }
			}
			return
		}
		usleep(500_000)
		resetConnection(client)
	}

	/// Resets the connection of `client` as it is closed.
	private func resetConnection(_ client: Int32) {
		var linger = linger(l_onoff: 1, l_linger: 0)
		setsockopt(client, SOL_SOCKET, SO_LINGER, &linger, socklen_t(MemoryLayout<linger>.size))
	}

	/// The empty document: it records the sign-in it read at its start, as Pi Roam's page head reads it.
	private static let emptyDocument = #"""
		<!doctype html><title>Pi</title><script>
		window.signInAtStart = localStorage.getItem("pi.sign-in");
		</script><div id=root></div>
		"""#

	/// The token of a request's `Authorization: Bearer <token>`, if any.
	private static func bearer(in head: String) -> String? {
		let line = head.split(separator: "\r\n").first { $0.lowercased().hasPrefix("authorization: bearer ") }
		return line.map { String($0.dropFirst("authorization: bearer ".count)) }
	}

	/// `/_pi-roam/signed-in` asked about `bearer`: 200 for a sign-in this Pi gave and did not revoke, else 401.
	private func checked(_ bearer: String) -> String {
		let valid =
			links.redeemedTokens.contains { Self.signIn(for: $0) == bearer }
			&& !state.withLock { $0.revoked.contains(bearer) }
		return valid
			? "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 4\r\nConnection: close\r\n\r\nnull"
			: "HTTP/1.1 401 Unauthorized\r\nContent-Type: text/plain\r\n"
				+ "Content-Length: 12\r\nConnection: close\r\n\r\nUnauthorized"
	}

	/// An answer with `body` of `type`.
	private static func ok(_ type: String, _ body: Data) -> Data {
		let head =
			"HTTP/1.1 200 OK\r\nContent-Type: \(type); charset=utf-8\r\n"
			+ "Content-Length: \(body.count)\r\nConnection: close\r\n\r\n"
		return Data(head.utf8) + body
	}

	/// The page's origin.
	var origin: URL { URL(string: "http://127.0.0.1:\(port)")! }

	/// The owner link's post: reads its body, answers the sign-in token for the current link's token (`signIn(for:)`)
	/// as Pi Roam does, 403 for any other.
	private func signIn(_ head: String, _ client: Int32) -> String {
		// A body shorter than its Content-Length is refused, not read as far as it came.
		let token = Loopback.body(after: head, from: client).flatMap {
			(try? JSONSerialization.jsonObject(with: $0) as? [String: String])?["token"]
		}
		guard let token, links.redeem(token) else {
			return "HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
		}
		let body = #"{"token":"\#(Self.signIn(for: token))","open":"/"}"#
		return
			"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n"
			+ "Content-Length: \(body.utf8.count)\r\nConnection: close\r\n\r\n\(body)"
	}

	/// The sign-in token the owner link with `token` gives.
	static func signIn(for token: String) -> String { "signed-in-\(token)" }

	/// The links handed out and the sign-ins accepted so far.
	var counts: (links: Int, signIns: Int) { links.counts }

	/// The tokens redeemed so far, in order.
	var redeemed: [String] { links.redeemedTokens }

	/// The paths of the documents requested so far (a request with a sign-in is none).
	var pages: [String] { state.withLock { $0.pageRequests } }

	/// The sign-ins `/_pi-roam/signed-in` was asked about so far, in order.
	var checks: [String] { state.withLock { $0.asked } }

	/// Revokes the sign-in `token`: `/_pi-roam/signed-in` refuses it from now on.
	func revoke(_ token: String) {
		state.withLock { _ = $0.revoked.insert(token) }
	}

	/// Holds back the answers to checks of the sign-in `token` (none: lets them go).
	///
	/// A check held is recorded at once.
	func holdChecks(of token: String?) {
		state.withLock { $0.heldCheck = token }
	}

	/// A sign-in the Pi gives elsewhere (another browser redeeming a link): valid, kept in no window.
	func signInElsewhere() -> String {
		let token = links.next()
		_ = links.redeem(token)
		return Self.signIn(for: token)
	}

	/// Leaves the next request on the command channel unanswered, the connection open: the client waits out its
	/// timeout.
	func silenceNextChannelRequest() {
		answers.silent.withLock { $0 += 1 }
	}

	/// Uses up the next owner link right after handing it out, as another `pi-roam` asking for one would.
	func useUpNextLink() {
		links.useUpNext()
	}

	/// Holds back the answers to document requests from now on (`true`), or lets them go; the sign-in's document
	/// (`/_pi-roam/signed-in`) is answered all the same.
	func hold(_ held: Bool) {
		state.withLock { $0.holding = held }
	}

	/// Holds back the answers to requests for the sign-in's document (`/_pi-roam/signed-in`) from now on (`true`), or
	/// lets them go.
	func holdSignInDocument(_ held: Bool) {
		state.withLock { $0.holdingSignInDocument = held }
	}

	/// How many owner links were posted to it, answered or held.
	var posts: Int { state.withLock { $0.redeemPosts } }

	/// Holds the answers to owner links' posts back (`true`) or lets them go.
	func holdRedeems(_ held: Bool) {
		state.withLock { $0.holdingRedeems = held }
	}

	/// While redeems are held, lets the posts numbered up to `count` through: the first `count` posts are answered.
	func letRedeemsThrough(_ count: Int) {
		state.withLock { $0.redeemsThrough = count }
	}

	/// Holds the channel's answers to owner link asks back (`true`) or lets them go: the link is handed out only once
	/// let go.
	func holdOwnerLinks(_ held: Bool) {
		answers.holdingLinks.withLock { $0 = held }
	}

	/// Resets the connection of every document request but the sign-in's (`/_pi-roam/signed-in`) from now on, with no
	/// answer (`true`): its page cannot be reached, though its channel and its sign-in answer.
	func resetPages(_ reset: Bool) {
		state.withLock { $0.resetting = reset }
	}

	/// Stops the page server and the channel: the Pi went away.
	func stop() {
		guard
			state.withLock({ state -> Bool in
				defer { state.serving = false }
				return state.serving
			})
		else { return }
		answers.holdingLinks.withLock { $0 = false }
		// A wait that blocks a thread has a deadline of its own (README, "How the tests are written").
		if listeners.wait(timeout: .now() + 10) == .timedOut {
			Issue.record("the stand-in Pi's listeners did not stop")
		}
		channel.stopListening()
	}

	/// Stops and removes the data directory.
	func close() {
		stop()
		channel.close()
	}

	/// Removes the app's persistent data store for this Pi, waiting while WebKit still holds it ("in use", also "by
	/// network process": it releases a page's store asynchronously).
	///
	/// No deadline of its own: the suite's `.timeLimit` bounds it, as it bounds `until`.
	@MainActor
	func removeStore() async throws {
		let id = piDataStoreID(for: piDataDirectory(dataDirectory))
		while true {
			do {
				return try await WKWebsiteDataStore.remove(forIdentifier: id)
			} catch let error as NSError where error.domain == "WKWebSiteDataStore" && error.code == 1 {
				try await Task.sleep(for: .milliseconds(50))
			}
		}
	}
}

/// What a TestPi's command channel answers, as the tests set it from their thread.
private final class ChannelAnswers: Sendable {
	/// The port the channel names: the Pi's first one, or another it listens on since (`listenOnAnotherPort`).
	let port: Mutex<Int>
	/// Whether its status says it is starting (no port yet), as a Pi's server does before it listens.
	let starting = Mutex(false)
	/// How many of the next requests to leave unanswered.
	let silent = Mutex(0)
	/// Whether owner link asks wait before they are answered.
	let holdingLinks = Mutex(false)
	/// The lines other server commands are answered with, by name.
	let commands = Mutex<[String: String]>([:])
	/// The Radius sign-in it acts out, if it acts as a Pi with the Radius plugin.
	let radius = Mutex<RadiusAct?>(nil)
	/// How many sign-outs were asked for.
	let radiusLogouts = Mutex(0)

	/// A Radius sign-in as the stand-in acts it out.
	enum RadiusAct {
		/// Signed out.
		case signedOut
		/// Signed in.
		case signedIn(organization: String)
	}

	/// The answer to the sign-in's command `name`, as the Radius plugin gives it (`commands.ts`), while it acts one
	/// out; none for another command.
	func radiusAnswer(to name: String) -> String? {
		radius.withLock { act -> String? in
			guard act != nil else { return nil }
			switch name {
			case "radius-status": break
			case "radius-logout":
				act = .signedOut
				radiusLogouts.withLock { $0 += 1 }
			default: return nil
			}
			let state: String =
				switch act {
				case .signedOut, nil: #""status":"signedOut","problem":null"#
				case .signedIn(let organization):
					#""status":"signedIn","gateway":"https://radius.pi.dev","organization":"\#(organization)","#
						+ #""user":"Ada Lovelace""#
				}
			return TestPi.answered(#"{\#(state),"server":null,"name":null,"settings":"/at/w/1/t/2/settings"}"#)
		}
	}

	init(port: Int) {
		self.port = Mutex(port)
	}
}

/// The owner links a TestPi hands out, as Pi Roam does: each one asked for makes the one before used up; a token is
/// redeemed once.
private final class Links: Sendable {
	private let prefix: String
	private let state = Mutex(State())

	/// The links handed out so far and the tokens redeemed.
	private struct State {
		var issued = 0
		var current = ""
		var redeemed: [String] = []
		/// How many links still to be used up right after they are handed out.
		var toUseUp = 0

		/// Issues a fresh link's token, which uses up the one before.
		mutating func issue(prefix: String) -> String {
			issued += 1
			current = "\(prefix)token-\(issued)"
			return current
		}
	}

	init(prefix: String) {
		self.prefix = prefix
	}

	/// A fresh link's token.
	func next() -> String {
		state.withLock { state in
			let given = state.issue(prefix: prefix)
			// Another `pi-roam` asking for a link right after the app: the app's is used up before it posts it.
			if state.toUseUp > 0 {
				state.toUseUp -= 1
				_ = state.issue(prefix: prefix)
			}
			return given
		}
	}

	/// Whether `token` is the current one, which it uses up.
	func redeem(_ token: String) -> Bool {
		state.withLock { state in
			guard token == state.current, !state.current.isEmpty else { return false }
			state.current = ""
			state.redeemed.append(token)
			return true
		}
	}

	/// Uses up the next link right after it is handed out.
	func useUpNext() {
		state.withLock { $0.toUseUp += 1 }
	}

	/// The links handed out and the tokens redeemed.
	var counts: (links: Int, signIns: Int) { state.withLock { ($0.issued, $0.redeemed.count) } }

	/// The tokens redeemed, in order.
	var redeemedTokens: [String] { state.withLock { $0.redeemed } }
}

extension NSView {
	/// The first web view in this view, if any.
	var anyWebView: WKWebView? {
		webView { _ in true }
	}
}
