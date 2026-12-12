// Which pages are the Pi's own (PageNavigation.swift): those on its origin (OriginTests.swift); none before the app
// connected.

import Foundation
import Testing

@testable import PiKit

@Suite struct PageNavigationTests {
	@Test(arguments: [
		("http://127.0.0.1:8789/w/x", "http://127.0.0.1:8789", true),
		("http://127.0.0.1:8790/", "http://127.0.0.1:8789", false),
		("http://localhost:8789/", "http://127.0.0.1:8789", false),
		("https://127.0.0.1:8789/", "http://127.0.0.1:8789", false),
		("http://127.0.0.1:8789/", nil, false),
	])
	func aPageIsThePisOwnOnlyOnItsOrigin(page: String, pi: String?, own: Bool) throws {
		let url = try #require(URL(string: page))
		#expect(PageNavigation.sameOrigin(url, pi.flatMap { URL(string: $0) }) == own)
	}
}
