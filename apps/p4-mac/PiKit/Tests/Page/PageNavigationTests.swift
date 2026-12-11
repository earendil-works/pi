// Which pages are the Pi's own (PageNavigation.swift): same scheme, host and port, a missing port being the scheme's
// default; none before the app connected. Where a followed link goes is tested on a real page in PiWindowModelTests
// (`aFollowedLinkOpensOutside…`).

import Foundation
import Testing

@testable import PiKit

@Suite struct PageNavigationTests {
	@Test(arguments: [
		("http://127.0.0.1:8789/w/x", "http://127.0.0.1:8789", true),
		("http://127.0.0.1/", "http://127.0.0.1:80", true),
		// ERNDL-1088: a remote Pi on https has 443.
		("https://pi.example/", "https://pi.example:443", true),
		("https://pi.example:443/w", "https://pi.example", true),
		// As the browser serializes origins (Origin.swift; Opus and Astra, review round 30).
		("https://pi.example/w", "https://Pi.Example", true),
		("http://127.0.0.1:8790/", "http://127.0.0.1:8789", false),
		("http://localhost:8789/", "http://127.0.0.1:8789", false),
		("https://pi.dev/", "http://127.0.0.1:8789", false),
		("https://pi.example:80/", "https://pi.example", false),
		("http://pi.example:443/", "http://pi.example", false),
		("http://127.0.0.1:8789/", nil, false),
	])
	func aPageIsThePisOwnOnlyOnItsOrigin(page: String, pi: String?, own: Bool) throws {
		let url = try #require(URL(string: page))
		#expect(PageNavigation.sameOrigin(url, pi.flatMap { URL(string: $0) }) == own)
	}
}
