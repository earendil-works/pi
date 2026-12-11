// A stand-in Pi for the model's tests: the command channel (a HeldSocket answering a running Pi and a fresh owner link
// on its port, which uses up the one before) and a server on 127.0.0.1. It takes the owner link's post as p4 does (a
// sign-in token for the current link's, a 403 for any other), answers `/_p4/signed-in` as p4 does (200 to a sign-in it
// gave and did not revoke, as `Bearer`; 401 otherwise, a document without one too), and answers every other request
// with an empty document, as a p4 whose page has not rendered yet would look to the app, which records the sign-in it
// read at its start (`window.signInAtStart`, as p4's page head reads it) and, holding none, runs the signed-out page's
// script as p4's base does (`SignedOutPageScripts`; it says `signedOut` to a host naming `signIn`); and
// (`/stand-in.html`: the bridge's shared stand-in page, with its script `/stand-in.js`, Fixture.swift;
// `/stand-in-signed-out.js`, the signed-out page's script; `/cut`: the start of one, then the connection reset;
// `/cut-once`: so the first time, then the empty document; `/stall`: the start of one, never the rest; `/garbled`: the
// start of one, then what is no HTTP; `/redirect-loop`: a redirect to itself; `/alert`: a document that alerts as it
// starts; the root is the stand-in page too if asked for), recording each document's path and each sign-in it was asked
// about. Its answers can be held back (`hold`, all but the sign-in's document, to keep a navigation provisional;
// `holdSignInDocument`, that one alone; `holdRedeems`, the owner links' posts; `holdChecks`, a sign-in's checks), its
// pages made unreachable (`resetPages`, all but the sign-in's document), and its status said as a starting Pi's
// (`answerStarting`).

import AppKit
import Darwin
import Foundation
import Testing
import WebKit

@testable import PiKit

final class TestPi: @unchecked Sendable {
	let channel: HeldSocket
	let port: Int
	private let lock = NSLock()
	private var serving = true
	private var holding = false
	private var holdingSignInDocument = false
	private var holdingRedeems = false
	private var redeemPosts = 0
	/// The sign-in whose checks are held back, if any.
	private var heldCheck: String?
	private var resetting = false
	private var revoked: Set<String> = []
	private var asked: [String] = []
	private let links: Links
	/// Whether the root is the stand-in page.
	private let standInRoot: Bool
	private let silent = Countdown()
	/// Whether its status says it is starting (no port yet), as a Pi's server does before it listens.
	private let startingStatus = Switch()
	private var pageRequests: [String] = []
	/// Whether `/cut-once` was cut.
	private var cutOnce = false
	/// The port the channel names: `port`, or another one the Pi listens on since (`listenOnAnotherPort`).
	private let named: NamedPort
	/// Its listeners, until each stopped.
	private let listeners = DispatchGroup()

	/// p4's page that checks a sign-in (p4's `SIGNED_IN_PATH`), as p4 names it: not the app's constant.
	static let signedIn = "/_p4/signed-in"

	/// The data directory the app is given.
	var dataDirectory: URL { channel.directory }

	/// A stand-in Pi whose root is the empty document, or the bridge's stand-in page (`standInRoot`).
	init(standInRoot: Bool = false) throws {
		self.standInRoot = standInRoot
		let (fd, port) = try Self.listening()
		self.port = port
		named = NamedPort(port)
		// Tokens apart from other Pis': a sign-in says which Pi gave it.
		links = Links(prefix: "pi\(port)-")
		let named = self.named
		let links = self.links
		let silent = self.silent
		let startingStatus = self.startingStatus
		do {
			channel = try HeldSocket { request in
				// Nil keeps the connection open, unanswered.
				guard !silent.take() else { return nil }
				let port = named.port
				guard request != #"{"kind":"status"}"# else {
					if startingStatus.on { return #"{"kind":"starting","pid":4242,"workers":[]}"# }
					return
						#"{"kind":"running","pid":4242,"workers":[],"port":\#(port),"version":"0.0.1","startedAt":1}"#
				}
				return #"{"kind":"answer","value":"http://127.0.0.1:\#(port)/_p4/sign-in/owner/#\#(links.next())"}"#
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
		startingStatus.on = on
	}

	/// Has the Pi also listen on another port, which its channel names from now on, as a Pi started again with the
	/// same data directory; the origin there.
	func listenOnAnotherPort() throws -> URL {
		let (fd, port) = try Self.listening()
		named.port = port
		accept(on: fd)
		return URL(string: "http://127.0.0.1:\(port)")!
	}

	/// A socket listening on a free port of 127.0.0.1, and the port.
	private static func listening() throws -> (Int32, Int) {
		let fd = Darwin.socket(AF_INET, SOCK_STREAM, 0)
		guard fd >= 0 else { throw POSIXError(POSIXErrorCode(rawValue: errno) ?? .EIO) }
		var address = sockaddr_in()
		address.sin_family = sa_family_t(AF_INET)
		address.sin_addr.s_addr = inet_addr("127.0.0.1")
		address.sin_port = 0
		var size = socklen_t(MemoryLayout<sockaddr_in>.size)
		let bound = withUnsafeMutablePointer(to: &address) {
			$0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
				bind(fd, $0, size) == 0 && getsockname(fd, $0, &size) == 0
			}
		}
		guard bound, listen(fd, 16) == 0 else {
			let code = POSIXErrorCode(rawValue: errno) ?? .EIO
			Darwin.close(fd)
			throw POSIXError(code)
		}
		return (fd, Int(UInt16(bigEndian: address.sin_port)))
	}

	/// Answers the connections `fd` accepts until the server stops, then closes it.
	private func accept(on fd: Int32) {
		listeners.enter()
		Thread.detachNewThread { [self] in
			while isServing {
				var entry = pollfd(fd: fd, events: Int16(POLLIN), revents: 0)
				guard poll(&entry, 1, 20) > 0 else { continue }
				let client = Darwin.accept(fd, nil, nil)
				guard client >= 0 else { continue }
				// One thread per connection: WebKit opens connections it sends nothing on (preconnects).
				Thread.detachNewThread { [self] in serve(client) }
			}
			Darwin.close(fd)
			listeners.leave()
		}
	}

	private var isServing: Bool { lock.withLock { serving } }

	/// Answers one connection: reads its request, waits while answers are held, writes the empty document.
	///
	/// Every wait gives up when the server stops.
	private func serve(_ client: Int32) {
		defer { Darwin.close(client) }
		var noSignal: Int32 = 1
		setsockopt(client, SOL_SOCKET, SO_NOSIGPIPE, &noSignal, socklen_t(MemoryLayout<Int32>.size))
		var request = Data()
		var byte: UInt8 = 0
		while !request.suffix(4).elementsEqual("\r\n\r\n".utf8) {
			var entry = pollfd(fd: client, events: Int16(POLLIN), revents: 0)
			guard isServing else { return }
			guard poll(&entry, 1, 20) > 0 else { continue }
			guard read(client, &byte, 1) == 1 else { return }
			request.append(byte)
		}
		let head = String(decoding: request, as: UTF8.self)
		let response: Data
		if head.hasPrefix("POST /_p4/sign-in/owner/ ") {
			lock.withLock { redeemPosts += 1 }
			while lock.withLock({ holdingRedeems && serving }) { usleep(10_000) }
			response = Data(signIn(head, client).utf8)
		} else if head.hasPrefix("GET \(Self.signedIn) "), let bearer = Self.bearer(in: head) {
			lock.withLock { asked.append(bearer) }
			while lock.withLock({ heldCheck == bearer && serving }) { usleep(10_000) }
			response = Data(checked(bearer).utf8)
		} else {
			let path = String(head.split(separator: " ").dropFirst().first ?? "")
			lock.withLock { pageRequests.append(path) }
			if path != Self.signedIn, lock.withLock({ resetting }) {
				resetConnection(client)
				return
			}
			while lock.withLock({ (path == Self.signedIn ? holdingSignInDocument : holding) && serving }) {
				usleep(10_000)
			}
			// The one cut of `/cut-once` claimed at once: requests come on threads of their own (Astra, review round
			// 38).
			let firstCut =
				path == "/cut-once"
				&& lock.withLock { () -> Bool in
					defer { cutOnce = true }
					return !cutOnce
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
				_ = Array((head + chunk).utf8).withUnsafeBufferPointer { write(client, $0.baseAddress, $0.count) }
				usleep(500_000)
				let garbage = "zz-not-a-chunk\r\n\r\n"
				_ = Array(garbage.utf8).withUnsafeBufferPointer { write(client, $0.baseAddress, $0.count) }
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
			} else if path == "/alert" {
				response = Self.ok(
					"text/html",
					Data("<!doctype html><title>Frame</title><script>alert('from the frame')</script>".utf8))
			} else if let file = Self.standIn[path == "/" && standInRoot ? "/stand-in.html" : path],
				let body = try? Data(contentsOf: hostBridgeFixture.appending(path: file.name))
			{
				response = Self.ok(file.type, body)
			} else {
				response = Self.ok("text/html", Data(Self.emptyDocument.utf8))
			}
		}
		var left = response[...]
		while !left.isEmpty {
			let written = left.withUnsafeBytes { write(client, $0.baseAddress, $0.count) }
			guard written > 0 else { return }
			left = left.dropFirst(written)
		}
	}

	/// Answers with the start of a document, enough for it to commit, never the rest: after half a second it resets the
	/// connection (`reset`), or it waits until the client closes it or the server stops.
	private func start(_ client: Int32, reset: Bool) {
		let start = "<!doctype html><title>Pi</title><div id=root></div>" + String(repeating: " ", count: 8192)
		let head = "HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: \(start.utf8.count + 100_000)\r\n\r\n"
		_ = Array((head + start).utf8).withUnsafeBufferPointer { write(client, $0.baseAddress, $0.count) }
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

	/// The empty document: it records the sign-in it read at its start, as p4's page head reads it, and with none runs
	/// the signed-out page's script in its head, as p4's base does (ERNDL-1474, section 6).
	///
	/// It records the kinds of the messages its page posts to the app (`window.posted`).
	private static let emptyDocument = #"""
		<!doctype html><title>Pi</title><script>
		window.posted = [];
		const handler = window.webkit?.messageHandlers?.piHost;
		if (handler) {
			const post = handler.postMessage.bind(handler);
			handler.postMessage = (message) => { window.posted.push(message?.kind); return post(message); };
		}
		window.signInAtStart = localStorage.getItem("pi.sign-in");
		if (window.signInAtStart === null) document.write('<script src="/stand-in-signed-out.js"></scr' + 'ipt>');
		</script><div id=root></div>
		"""#

	/// The token of a request's `Authorization: Bearer <token>`, if any.
	private static func bearer(in head: String) -> String? {
		let line = head.split(separator: "\r\n").first { $0.lowercased().hasPrefix("authorization: bearer ") }
		return line.map { String($0.dropFirst("authorization: bearer ".count)) }
	}

	/// `/_p4/signed-in` asked about `bearer`: 200 for a sign-in this Pi gave and did not revoke, else 401.
	private func checked(_ bearer: String) -> String {
		let valid =
			links.redeemedTokens.contains { Self.signIn(for: $0) == bearer }
			&& !lock.withLock { revoked.contains(bearer) }
		return valid
			? "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 4\r\nConnection: close\r\n\r\nnull"
			: "HTTP/1.1 401 Unauthorized\r\nContent-Type: text/plain\r\n"
				+ "Content-Length: 12\r\nConnection: close\r\n\r\nUnauthorized"
	}

	/// The shared stand-in's files by path, each with its type: p4's real page bridge in a small page.
	private static let standIn: [String: (name: String, type: String)] = [
		"/stand-in.html": ("stand-in.html", "text/html"), "/stand-in.js": ("stand-in.js", "text/javascript"),
		"/stand-in-signed-out.js": ("stand-in-signed-out.js", "text/javascript"),
	]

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
	/// as p4 does, 403 for any other.
	private func signIn(_ head: String, _ client: Int32) -> String {
		let length =
			head.split(separator: "\r\n").first { $0.lowercased().hasPrefix("content-length:") }
			.flatMap { Int($0.split(separator: ":")[1].trimmingCharacters(in: .whitespaces)) } ?? 0
		var posted = [UInt8](repeating: 0, count: length)
		var got = 0
		while got < length {
			let n = read(client, &posted[got], length - got)
			guard n > 0 else { break }
			got += n
		}
		let token = (try? JSONSerialization.jsonObject(with: Data(posted)) as? [String: String])?["token"]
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
	var pages: [String] { lock.withLock { pageRequests } }

	/// The sign-ins `/_p4/signed-in` was asked about so far, in order.
	var checks: [String] { lock.withLock { asked } }

	/// Revokes the sign-in `token`: `/_p4/signed-in` refuses it from now on.
	func revoke(_ token: String) {
		lock.withLock { _ = revoked.insert(token) }
	}

	/// Holds back the answers to checks of the sign-in `token` (none: lets them go).
	///
	/// A check held is recorded at once.
	func holdChecks(of token: String?) {
		lock.withLock { heldCheck = token }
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
		silent.add()
	}

	/// Uses up the next owner link right after handing it out, as another `p4` asking for one would.
	func useUpNextLink() {
		links.useUpNext()
	}

	/// Holds back the answers to document requests from now on (`true`), or lets them go; the sign-in's document
	/// (`/_p4/signed-in`) is answered all the same.
	func hold(_ held: Bool) {
		lock.withLock { holding = held }
	}

	/// Holds back the answers to requests for the sign-in's document (`/_p4/signed-in`) from now on (`true`), or lets
	/// them go.
	func holdSignInDocument(_ held: Bool) {
		lock.withLock { holdingSignInDocument = held }
	}

	/// How many owner links were posted to it, answered or held.
	var posts: Int { lock.withLock { redeemPosts } }

	/// Holds the answers to owner links' posts back (`true`) or lets them go.
	func holdRedeems(_ held: Bool) {
		lock.withLock { holdingRedeems = held }
	}

	/// Resets the connection of every document request but the sign-in's (`/_p4/signed-in`) from now on, with no answer
	/// (`true`): its page cannot be reached, though its channel and its sign-in answer.
	func resetPages(_ reset: Bool) {
		lock.withLock { resetting = reset }
	}

	/// Stops the page server and the channel: the Pi went away.
	func stop() {
		guard
			lock.withLock({ () -> Bool in
				defer { serving = false }
				return serving
			})
		else { return }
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

/// A switch other threads read.
private final class Switch: @unchecked Sendable {
	private let lock = NSLock()
	private var value = false

	var on: Bool {
		get { lock.withLock { value } }
		set { lock.withLock { value = newValue } }
	}
}

/// The port a TestPi's channel names.
private final class NamedPort: @unchecked Sendable {
	private let lock = NSLock()
	private var current: Int

	init(_ port: Int) {
		current = port
	}

	var port: Int {
		get { lock.withLock { current } }
		set { lock.withLock { current = newValue } }
	}
}

/// The owner links a TestPi hands out, as p4 does: each one asked for makes the one before used up; a token is redeemed
/// once.
private final class Links: @unchecked Sendable {
	private let prefix: String
	private let lock = NSLock()
	private var issued = 0
	private var current = ""
	private var redeemed: [String] = []
	/// How many links still to be used up right after they are handed out.
	private var toUseUp = 0

	init(prefix: String) {
		self.prefix = prefix
	}

	/// A fresh link's token.
	func next() -> String {
		lock.withLock {
			let given = issue()
			// Another `p4` asking for a link right after the app: the app's is used up before it posts it.
			if toUseUp > 0 {
				toUseUp -= 1
				_ = issue()
			}
			return given
		}
	}

	private func issue() -> String {
		issued += 1
		current = "\(prefix)token-\(issued)"
		return current
	}

	/// Whether `token` is the current one, which it uses up.
	func redeem(_ token: String) -> Bool {
		lock.withLock {
			guard token == current, !current.isEmpty else { return false }
			current = ""
			redeemed.append(token)
			return true
		}
	}

	/// Uses up the next link right after it is handed out.
	func useUpNext() {
		lock.withLock { toUseUp += 1 }
	}

	/// The links handed out and the tokens redeemed.
	var counts: (links: Int, signIns: Int) { lock.withLock { (issued, redeemed.count) } }

	/// The tokens redeemed, in order.
	var redeemedTokens: [String] { lock.withLock { redeemed } }
}

/// How many of the next requests to leave unanswered.
private final class Countdown: @unchecked Sendable {
	private let lock = NSLock()
	private var left = 0

	/// One more to leave unanswered.
	func add() {
		lock.withLock { left += 1 }
	}

	/// Whether to leave this one unanswered, counting it.
	func take() -> Bool {
		lock.withLock {
			guard left > 0 else { return false }
			left -= 1
			return true
		}
	}
}

extension NSView {
	/// The first web view in this view, if any.
	var anyWebView: WKWebView? {
		webView { _ in true }
	}
}

extension WKWebView {
	/// Has WebKit draw this web view's frames also while it finds the window occluded (behind other windows, or on
	/// another Space, as the tests' windows are): the stand-in page says `ready` only once its frames are on screen.
	///
	/// WebKit's own switch, as its own tests use it (no public API turns it off).
	func drawWhileOccluded() throws {
		let occlusion = NSSelectorFromString("_setWindowOcclusionDetectionEnabled:")
		try #require(responds(to: occlusion))
		typealias Setter = @convention(c) (AnyObject, Selector, Bool) -> Void
		unsafeBitCast(method(for: occlusion), to: Setter.self)(self, occlusion, false)
	}
}
