// Origins (Origin.swift) as a browser serializes them (`location.origin`): the scheme and a name in lowercase (in
// punycode, escapes decoded), IPv4 in dotted decimal, IPv6 compressed and in brackets also when WebKit's frame info
// names it without, the port only when it is not the scheme's default; none without a scheme or a host a browser takes.

import Foundation
import Testing

@testable import PiCore

@Suite struct OriginTests {
	@Test func aURLsOriginIsSerializedAsTheBrowserDoes() {
		// What the app's script compares `location.origin` with, not the page's `URL`.
		let cases = [
			"http://127.0.0.1:8789": "http://127.0.0.1:8789",
			"http://127.0.0.1:8789/": "http://127.0.0.1:8789",
			"http://pi.example:80/w": "http://pi.example",
			"http://pi.example:443": "http://pi.example:443",
			"https://pi.example:80": "https://pi.example:80",
			"https://Pi.Example:443": "https://pi.example",
			"HTTPS://pi.example:8443/x?y#z": "https://pi.example:8443",
			"http://[::1]:8080": "http://[::1]:8080",
			// As the browser spells them.
			"http://ex%41mple.com": "http://example.com",
			"https://bücher.example": "https://xn--bcher-kva.example",
			"http://[0:0::1]": "http://[::1]",
			"https://[2001:0db8:0:0:0:0:0:1]:8443": "https://[2001:db8::1]:8443",
			"http://127.1:8789": "http://127.0.0.1:8789",
			"http://0x7f.0.0.1": "http://127.0.0.1",
			"http://127.0.0.1.:8080": "http://127.0.0.1:8080",
			"http://[::ffff:192.0.2.128]:8080": "http://[::ffff:c000:280]:8080",
			"http://[::127.0.0.1]": "http://[::7f00:1]",
			"http://[1:0:0:2:0:0:0:3]": "http://[1:0:0:2::3]",
			"http://[1:0:2:0:3:0:4:5]": "http://[1:0:2:0:3:0:4:5]",
			"https://pi+dev.example": "https://pi+dev.example",
		]
		for (url, origin) in cases { #expect(Origin(URL(string: url)!)?.serialized == origin, "\(url)") }
		#expect(Origin(URL(string: "about:blank")!) == nil)
	}

	@Test func aFramesOriginIsSerializedAsItsURLsIs() {
		#expect(Origin(scheme: "http", host: "127.0.0.1", port: 8789) == Origin(URL(string: "http://127.0.0.1:8789")!))
		#expect(Origin(scheme: "https", host: "pi.example", port: 443)?.serialized == "https://pi.example")
		#expect(Origin(scheme: "https", host: "pi.example", port: nil)?.serialized == "https://pi.example")
		#expect(
			Origin(scheme: "https", host: "pi.example", port: 0)?.serialized == "https://pi.example",
			"WebKit's default port")
		#expect(Origin(scheme: "http", host: "::1", port: 8080)?.serialized == "http://[::1]:8080")
		#expect(Origin(scheme: "http", host: "[::1]", port: 8080)?.serialized == "http://[::1]:8080")
		#expect(Origin(scheme: "http", host: "", port: 80) == nil)
		// A host no browser takes has none, never a trap.
		#expect(Origin(scheme: "http", host: "bücher.example", port: nil) == nil, "not in punycode")
		#expect(Origin(scheme: "http", host: "fe80::1%en0", port: nil) == nil)
		#expect(Origin(scheme: "http", host: "a b", port: nil) == nil)
		#expect(Origin(scheme: "http", host: "1.2.3.999", port: nil) == nil)
	}
}
