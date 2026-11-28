// A stand-in Pi for the model's tests: the command channel (a HeldSocket answering a running Pi and an owner link on
// its port) and a page server on 127.0.0.1 that answers every request with an empty document, as a p3 whose page has
// not rendered yet would look to the app. Its answers can be held back (`hold`) to keep a navigation provisional.
import Darwin
import Foundation
@testable import PiKit

final class TestPi: @unchecked Sendable {
	let channel: HeldSocket
	let port: Int
	private let fd: Int32
	private let lock = NSLock()
	private var serving = true
	private var holding = false
	private let stopped = DispatchSemaphore(value: 0)

	/// The data directory the app is given.
	var dataDirectory: URL { channel.directory }

	init() throws {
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
		channel = try HeldSocket(
			status: #"{"kind":"running","pid":4242,"workers":[],"port":\#(port),"version":"0.0.1","startedAt":1}"#,
			command: #"{"kind":"answer","value":"http://127.0.0.1:\#(port)/_p3/owner#token"}"#)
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
		while lock.withLock({ holding && serving }) { usleep(10_000) }
		let body = "<!doctype html><title>Pi</title><div id=root></div>"
		let response = "HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: \(body.utf8.count)\r\nConnection: close\r\n\r\n\(body)"
		_ = Array(response.utf8).withUnsafeBufferPointer { write(client, $0.baseAddress, $0.count) }
	}

	/// The page's origin.
	var origin: URL { URL(string: "http://127.0.0.1:\(port)")! }

	/// Holds back the answers to requests from now on (`true`), or lets them go.
	func hold(_ held: Bool) {
		lock.withLock { holding = held }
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
}
