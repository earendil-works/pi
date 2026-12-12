// The tests' HTTP stand-ins on 127.0.0.1 (TestPi, StandInDl, PageSignInTests' server): a listening socket on a free
// port, the loop that accepts its connections and reads each request's head, a request's body, and a write of a whole
// answer.

import Darwin
import Foundation

enum Loopback {
	/// A socket listening on a free port of 127.0.0.1, and the port.
	static func listening() throws -> (Int32, Int) {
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

	/// Accepts the connections of `fd` while `serving` holds, then closes it and calls `ended`; each connection on a
	/// thread of its own, its request's head (up to the blank line) read and given to `serve` with the connection,
	/// which is closed after.
	///
	/// Every read gives up once `serving` no longer holds: a client that sends nothing (WebKit's preconnects) holds up
	/// no stop.
	static func accept(
		on fd: Int32, while serving: @escaping @Sendable () -> Bool, ended: @escaping @Sendable () -> Void = {},
		serve: @escaping @Sendable (_ head: String, _ client: Int32) -> Void
	) {
		Thread.detachNewThread {
			while serving() {
				var entry = pollfd(fd: fd, events: Int16(POLLIN), revents: 0)
				guard poll(&entry, 1, 20) > 0 else { continue }
				let client = Darwin.accept(fd, nil, nil)
				guard client >= 0 else { continue }
				Thread.detachNewThread {
					defer { Darwin.close(client) }
					// A write to a connection the client dropped fails instead of raising SIGPIPE, which would end the
					// whole test process.
					var noSignal: Int32 = 1
					setsockopt(client, SOL_SOCKET, SO_NOSIGPIPE, &noSignal, socklen_t(MemoryLayout<Int32>.size))
					var head = Data()
					var byte: UInt8 = 0
					while !head.suffix(4).elementsEqual("\r\n\r\n".utf8) {
						var entry = pollfd(fd: client, events: Int16(POLLIN), revents: 0)
						guard serving() else { return }
						guard poll(&entry, 1, 20) > 0 else { continue }
						guard read(client, &byte, 1) == 1 else { return }
						head.append(byte)
					}
					serve(String(decoding: head, as: UTF8.self), client)
				}
			}
			Darwin.close(fd)
			ended()
		}
	}

	/// The body `client` sends after `head`: as much as its `Content-Length` says, or what came before the connection
	/// ended.
	static func body(after head: String, from client: Int32) -> Data {
		let length =
			head.split(separator: "\r\n").first { $0.lowercased().hasPrefix("content-length:") }
			.flatMap { Int($0.dropFirst("content-length:".count).trimmingCharacters(in: .whitespaces)) } ?? 0
		var body = [UInt8](repeating: 0, count: length)
		var got = 0
		while got < length {
			let n = read(client, &body[got], length - got)
			guard n > 0 else { break }
			got += n
		}
		return Data(body[0..<got])
	}

	/// Writes all of `data` to `client`, or as much as it takes before the connection fails.
	static func write(_ data: Data, to client: Int32) {
		var left = data[...]
		while !left.isEmpty {
			let written = left.withUnsafeBytes { Darwin.write(client, $0.baseAddress, $0.count) }
			guard written > 0 else { return }
			left = left.dropFirst(written)
		}
	}
}
