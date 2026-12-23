// A web origin as a browser serializes it (`location.origin`): the one form in which the app compares origins, whether
// they come from a URL (the Pi's, a navigation's) or from WebKit's frame info (a page message's sender), and the form
// the app's script compares `location.origin` with (HostBridge.swift). The scheme in lowercase; the host as the browser
// spells it: a name in lowercase ASCII (an international one in punycode, percent-escapes decoded), an IPv4 address in
// dotted decimal, an IPv6 address in hex groups, compressed and in brackets; the port only when it is not the scheme's
// default (ERNDL-1088: a remote Pi on https has 443). Two spellings of one origin compare equal, and the browser's own
// string matches (Opus and Astra, review rounds 30 to 32). A host no browser takes (a space, an IPv6 zone) has no
// origin, and so has a spelling outside these forms, such as a percent-encoded international name: it is refused both
// ways, never taken in and not answered. The app's own Pis are `http://127.0.0.1:<port>`.

import Darwin
import Foundation
import WebKit

/// A web origin, serialized as a browser does.
public struct Origin: Equatable, Sendable {
	/// `scheme://host[:port]`, as `location.origin` has it.
	public let serialized: String

	/// The origin of `url`; none for a URL without a scheme or a host a browser takes.
	public init?(_ url: URL) {
		// Decoded: percent-escapes resolved, an international name in punycode, an IPv6 address without brackets.
		self.init(scheme: url.scheme, host: url.host(percentEncoded: false), port: url.port)
	}

	/// The origin of a frame as WebKit gives it; none for an opaque one (a sandboxed frame, `data:`), which has no
	/// scheme or host.
	///
	/// On the main actor, where WebKit gives its frames.
	@MainActor public init?(_ frame: WKSecurityOrigin) {
		self.init(scheme: frame.protocol, host: frame.host, port: frame.port)
	}

	/// The origin of `scheme`, `host` and `port` (`nil`, 0 as WebKit gives a default port, or the scheme's default:
	/// none in the serialization); none without a scheme or a host a browser takes.
	init?(scheme: String?, host: String?, port: Int?) {
		guard let scheme, let host = host.flatMap(Self.canonical) else { return nil }
		let lowercased = scheme.lowercased()
		let port = port == 0 || port == Self.defaultPort(of: lowercased) ? nil : port
		serialized = "\(lowercased)://\(host)" + (port.map { ":\($0)" } ?? "")
	}

	/// `host` as a browser spells it in an origin (see the header), or none.
	private static func canonical(_ host: String) -> String? {
		// WebKit's frame info names an IPv6 host without its brackets, a URL's decoded host too, its string with them.
		let bare = host.hasPrefix("[") && host.hasSuffix("]") ? String(host.dropFirst().dropLast()) : host
		if bare.contains(":") {
			var address = in6_addr()
			// A zone (`%en0`) is in no origin; Darwin's parser would take it.
			guard !bare.contains("%"), inet_pton(AF_INET6, bare, &address) == 1 else { return nil }
			return "[\(address6(address))]"
		}
		let name = bare.lowercased()
		guard !name.isEmpty, name.unicodeScalars.allSatisfy(Self.nameCharacters.contains) else { return nil }
		// A name whose last label is a number is an IPv4 address, in any of the forms a browser takes (`127.1`, hex, a
		// dot after it).
		var labels = name.split(separator: ".", omittingEmptySubsequences: false)
		if labels.count > 1, labels.last?.isEmpty == true { labels.removeLast() }
		guard let last = labels.last, isNumber(last) else { return name }
		var address = in_addr()
		guard inet_aton(labels.joined(separator: "."), &address) == 1 else { return nil }
		return address4(address)
	}

	/// Whether `label` is a number as a part of an IPv4 address: decimal digits, or `0x` and hex digits.
	private static func isNumber(_ label: Substring) -> Bool {
		guard label.hasPrefix("0x") else { return !label.isEmpty && label.allSatisfy { $0.isASCII && $0.isNumber } }
		return label.dropFirst(2).allSatisfy(\.isHexDigit)
	}

	/// What a name may hold: printable ASCII but the URL standard's forbidden domain code points (a lowercased name in
	/// punycode is ASCII).
	private static let nameCharacters = CharacterSet(charactersIn: Unicode.Scalar(0x21)...Unicode.Scalar(0x7E))
		.subtracting(CharacterSet(charactersIn: "#%/:<>?@[\\]^|"))

	/// `address` in dotted decimal (its bytes are in network order).
	private static func address4(_ address: in_addr) -> String {
		withUnsafeBytes(of: address.s_addr) { $0.map(String.init).joined(separator: ".") }
	}

	/// `address` as the URL standard writes it: eight hex groups, the first longest run of two or more zero groups
	/// written `::`; an IPv4 tail in hex too (Darwin's `inet_ntop` writes it dotted: Astra, review round 32).
	private static func address6(_ address: in6_addr) -> String {
		let bytes = withUnsafeBytes(of: address) { Array($0) }
		let groups = stride(from: 0, to: 16, by: 2).map { UInt16(bytes[$0]) << 8 | UInt16(bytes[$0 + 1]) }
		var zeros: Range<Int>?
		var start = 0
		while start < groups.count {
			guard groups[start] == 0 else {
				start += 1
				continue
			}
			let end: Int = groups[start...].firstIndex(where: { $0 != 0 }) ?? groups.count
			if end - start > max(1, zeros?.count ?? 0) { zeros = start..<end }
			start = end
		}
		let hex = { (range: Range<Int>) in groups[range].map { String($0, radix: 16) }.joined(separator: ":") }
		guard let zeros else { return hex(0..<groups.count) }
		return hex(0..<zeros.lowerBound) + "::" + hex(zeros.upperBound..<groups.count)
	}

	/// The port a URL of `scheme` naming none has, if the scheme has one.
	private static func defaultPort(of scheme: String) -> Int? {
		switch scheme {
		case "http": 80
		case "https": 443
		default: nil
		}
	}
}
