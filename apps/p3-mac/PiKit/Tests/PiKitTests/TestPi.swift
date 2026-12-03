// A stand-in Pi for the model's tests: the command channel (a HeldSocket answering a running Pi and a fresh owner link
// on its port, which uses up the one before) and a server on 127.0.0.1. It takes the owner link's post as p3 does (a
// sign-in cookie for the current token, named per Pi as p3's `p3-<id>`, a 403 for any other) and answers every other
// request with an empty document, as a p3 whose page has not rendered yet would look to the app (`/stand-in.html`: the
// bridge's shared stand-in page, with its script `/stand-in.js`, Fixture.swift; `/cut`: the start of one, then the
// connection reset; `/stall`: the start of one, never the rest; `/garbled`: the start of one, then what is no HTTP;
// `/redirect-loop`: a redirect to itself; `/alert`: a document that alerts as it starts; the root is the stand-in page
// too if asked for), recording the sign-in cookies it came with, its own and any other Pi's. Its answers can be held
// back (`hold`) to keep a navigation provisional, and its pages made unreachable (`resetPages`).
import Darwin
import AppKit
import Foundation
import Testing
import WebKit
@testable import PiKit

final class TestPi: @unchecked Sendable {
	let channel: HeldSocket
	let port: Int
	private let fd: Int32
	private let lock = NSLock()
	private var serving = true
	private var holding = false
	private var resetting = false
	private let links: Links
	/// Whether the root is the stand-in page.
	private let standInRoot: Bool
	private let silent = Countdown()
	private var pageRequests: [(path: String, cookies: [String: String])] = []
	private let stopped = DispatchSemaphore(value: 0)

	/// The data directory the app is given.
	var dataDirectory: URL { channel.directory }

	/// A stand-in Pi whose root is the empty document, or the bridge's stand-in page (`standInRoot`).
	init(standInRoot: Bool = false) throws {
		self.standInRoot = standInRoot
		let fd = Darwin.socket(AF_INET, SOCK_STREAM, 0)
		self.fd = fd
		var address = sockaddr_in()
		address.sin_family = sa_family_t(AF_INET)
		address.sin_addr.s_addr = inet_addr("127.0.0.1")
		address.sin_port = 0
		var size = socklen_t(MemoryLayout<sockaddr_in>.size)
		let bound = withUnsafeMutablePointer(to: &address) {
			$0.withMemoryRebound(to: sockaddr.self, capacity: 1) { bind(fd, $0, size) == 0 && getsockname(fd, $0, &size) == 0 }
		}
		guard bound, listen(fd, 16) == 0 else { throw POSIXError(.EADDRINUSE) }
		port = Int(UInt16(bigEndian: address.sin_port))
		// Tokens apart from other Pis': a cookie's value says which Pi set it.
		links = Links(prefix: "pi\(port)-")
		let running = #"{"kind":"running","pid":4242,"workers":[],"port":\#(port),"version":"0.0.1","startedAt":1}"#
		let port = self.port
		let links = self.links
		let silent = self.silent
		channel = try HeldSocket { request in
			// Nil keeps the connection open, unanswered.
			guard !silent.take() else { return nil }
			guard request != #"{"kind":"status"}"# else { return running }
			return #"{"kind":"answer","value":"http://127.0.0.1:\#(port)/_p3/owner#\#(links.next())"}"#
		}
		Thread.detachNewThread { [self] in
			while isServing {
				var entry = pollfd(fd: fd, events: Int16(POLLIN), revents: 0)
				guard poll(&entry, 1, 20) > 0 else { continue }
				let client = accept(fd, nil, nil)
				guard client >= 0 else { continue }
				// One thread per connection: WebKit opens connections it sends nothing on (preconnects).
				Thread.detachNewThread { [self] in serve(client) }
			}
			Darwin.close(fd)
			stopped.signal()
		}
	}

	private var isServing: Bool { lock.withLock { serving } }

	/// Answers one connection: reads its request, waits while answers are held, writes the empty document. Every wait
	/// gives up when the server stops.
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
		if head.hasPrefix("POST /_p3/owner ") {
			response = Data(signIn(head, client).utf8)
		} else {
			let path = String(head.split(separator: " ").dropFirst().first ?? "")
			// The sign-in cookies, any Pi's, from a line `Cookie: a=b; p3-pi1234=<token>`.
			var cookies: [String: String] = [:]
			for line in head.split(separator: "\r\n") where line.lowercased().hasPrefix("cookie:") {
				for pair in line.dropFirst("cookie:".count).split(separator: ";") {
					let parts = pair.trimmingCharacters(in: .whitespaces).split(separator: "=", maxSplits: 1).map(String.init)
					if parts.count == 2, parts[0].hasPrefix("p3-") { cookies[parts[0]] = parts[1] }
				}
			}
			lock.withLock { pageRequests.append((path, cookies)) }
			if lock.withLock({ resetting }) {
				resetConnection(client)
				return
			}
			while lock.withLock({ holding && serving }) { usleep(10_000) }
			if path == "/cut" || path == "/stall" {
				start(client, reset: path == "/cut")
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
			if path == "/redirect-loop" {
				response = Data("HTTP/1.1 302 Found\r\nLocation: /redirect-loop\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".utf8)
			} else if path == "/alert" {
				response = Self.ok("text/html", Data("<!doctype html><title>Frame</title><script>alert('from the frame')</script>".utf8))
			} else if let file = Self.standIn[path == "/" && standInRoot ? "/stand-in.html" : path], let body = try? Data(contentsOf: hostBridgeFixture.appending(path: file.name)) {
				response = Self.ok(file.type, body)
			} else {
				response = Self.ok("text/html", Data("<!doctype html><title>Pi</title><div id=root></div>".utf8))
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

	/// Resets `client`'s connection as it is closed.
	private func resetConnection(_ client: Int32) {
		var linger = linger(l_onoff: 1, l_linger: 0)
		setsockopt(client, SOL_SOCKET, SO_LINGER, &linger, socklen_t(MemoryLayout<linger>.size))
	}

	/// The name of this Pi's sign-in cookie.
	var cookieName: String { "p3-pi\(port)" }

	/// The shared stand-in's files by path, each with its type: p3's real page bridge in a small page.
	private static let standIn: [String: (name: String, type: String)] = [
		"/stand-in.html": ("stand-in.html", "text/html"), "/stand-in.js": ("stand-in.js", "text/javascript"),
	]

	/// An answer with `body` of `type`.
	private static func ok(_ type: String, _ body: Data) -> Data {
		let head = "HTTP/1.1 200 OK\r\nContent-Type: \(type); charset=utf-8\r\nContent-Length: \(body.count)\r\nConnection: close\r\n\r\n"
		return Data(head.utf8) + body
	}

	/// The page's origin.
	var origin: URL { URL(string: "http://127.0.0.1:\(port)")! }

	/// The owner link's post: reads its body, answers a sign-in cookie for the current token (`cookieName`, the token
	/// its value), 403 for any other.
	private func signIn(_ head: String, _ client: Int32) -> String {
		let length = head.split(separator: "\r\n").first { $0.lowercased().hasPrefix("content-length:") }
			.flatMap { Int($0.split(separator: ":")[1].trimmingCharacters(in: .whitespaces)) } ?? 0
		var posted = [UInt8](repeating: 0, count: length)
		var got = 0
		while got < length {
			let n = read(client, &posted[got], length - got)
			guard n > 0 else { break }
			got += n
		}
		let token = (try? JSONSerialization.jsonObject(with: Data(posted)) as? [String: String])?["token"]
		guard let token, links.redeem(token) else { return "HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n" }
		let body = #""signed in""#
		return "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nSet-Cookie: \(cookieName)=\(token); Path=/; HttpOnly; SameSite=Lax\r\nContent-Length: \(body.utf8.count)\r\nConnection: close\r\n\r\n\(body)"
	}

	/// The links handed out and the sign-ins accepted so far.
	var counts: (links: Int, signIns: Int) { links.counts }

	/// The tokens redeemed so far, in order.
	var redeemed: [String] { links.redeemedTokens }

	/// The pages requested so far, each with the sign-in cookies it came with, by name.
	var pages: [(path: String, cookies: [String: String])] { lock.withLock { pageRequests } }

	/// Leaves the next request on the command channel unanswered, the connection open: the client waits out its
	/// timeout.
	func silenceNextChannelRequest() {
		silent.add()
	}

	/// Uses up the next owner link right after handing it out, as another `p3` asking for one would.
	func useUpNextLink() {
		links.useUpNext()
	}

	/// Holds back the answers to requests from now on (`true`), or lets them go.
	func hold(_ held: Bool) {
		lock.withLock { holding = held }
	}

	/// Resets the connection of every page request from now on, with no answer (`true`): its page cannot be reached,
	/// though its channel answers and it takes its owner links.
	func resetPages(_ reset: Bool) {
		lock.withLock { resetting = reset }
	}

	/// Stops the page server and the channel: the Pi went away.
	func stop() {
		guard lock.withLock({ () -> Bool in defer { serving = false }; return serving }) else { return }
		stopped.wait()
		channel.stopListening()
	}

	/// Stops and removes the data directory.
	func close() {
		stop()
		channel.close()
	}

	/// Removes the app's persistent data store for this Pi, waiting while WebKit still holds it ("in use", also "by
	/// network process": it releases a page's store asynchronously), up to 10 s (5 s ran out under load, with the
	/// checks running beside the tests, round 20).
	@MainActor
	func removeStore() async throws {
		let id = piDataStoreID(for: piDataDirectory(dataDirectory))
		let deadline = ContinuousClock.now + .seconds(10)
		while true {
			do {
				return try await WKWebsiteDataStore.remove(forIdentifier: id)
			} catch let error as NSError where error.domain == "WKWebSiteDataStore" && error.code == 1 && ContinuousClock.now < deadline {
				try await Task.sleep(for: .milliseconds(50))
			}
		}
	}
}

/// The owner links a TestPi hands out, as p3 does: each one asked for makes the one before used up; a token is redeemed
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
			// Another `p3` asking for a link right after the app: the app's is used up before it posts it.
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
	/// WebKit's own switch, as its own tests use it (no public API turns it off).
	func drawWhileOccluded() throws {
		let occlusion = NSSelectorFromString("_setWindowOcclusionDetectionEnabled:")
		try #require(responds(to: occlusion))
		typealias Setter = @convention(c) (AnyObject, Selector, Bool) -> Void
		unsafeBitCast(method(for: occlusion), to: Setter.self)(self, occlusion, false)
	}
}
