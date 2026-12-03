// Which pages are the Pi's own (PageNavigation.swift): same scheme, host and port, a missing port being the scheme's
// default; none before the app connected.
import Foundation
import Testing
@testable import PiKit

@Suite struct PageNavigationTests {
	let pi = URL(string: "http://127.0.0.1:8789")!

	@Test func thePisOwnPagesAreOnItsOrigin() {
		#expect(PageNavigation.sameOrigin(URL(string: "http://127.0.0.1:8789/w/x")!, pi))
		#expect(PageNavigation.sameOrigin(URL(string: "http://127.0.0.1/")!, URL(string: "http://127.0.0.1:80")!))
		// ERNDL-1088: a remote Pi on https has 443.
		#expect(PageNavigation.sameOrigin(URL(string: "https://pi.example/")!, URL(string: "https://pi.example:443")!))
		#expect(PageNavigation.sameOrigin(URL(string: "https://pi.example:443/w")!, URL(string: "https://pi.example")!))
		// As the browser serializes origins (Origin.swift; Opus and Astra, review round 30).
		#expect(PageNavigation.sameOrigin(URL(string: "https://pi.example/w")!, URL(string: "https://Pi.Example")!))
	}

	@Test func otherSitesAreNot() {
		#expect(!PageNavigation.sameOrigin(URL(string: "http://127.0.0.1:8790/")!, pi))
		#expect(!PageNavigation.sameOrigin(URL(string: "http://localhost:8789/")!, pi))
		#expect(!PageNavigation.sameOrigin(URL(string: "https://pi.dev/")!, pi))
		#expect(!PageNavigation.sameOrigin(URL(string: "https://pi.example:80/")!, URL(string: "https://pi.example")!))
		#expect(!PageNavigation.sameOrigin(URL(string: "http://pi.example:443/")!, URL(string: "http://pi.example")!))
		#expect(!PageNavigation.sameOrigin(URL(string: "http://127.0.0.1:8789/")!, nil))
	}
}
