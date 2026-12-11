// The app's side of the host bridge (HostBridge.swift): messages are taken only from the main frame on the Pi's own
// origin, a port WebKit gives as 0 and an origin naming none both being the scheme's default (80 for http, 443 for
// https: ERNDL-1088), compared as the browser serializes origins (Origin.swift); the page's messages are read as the
// bridge has them (beyond the shared cases, ConformanceTests.swift): version first, a Bool or a text no number, closed
// objects down to a control's box, lengths in code points; the app's messages are the spec's, field by field; the first
// values are kept for the `hello` and carry no number, each change and each `hello` take the next one; messages waiting
// to go out keep no released page alive, and go nowhere once the app signed in anew, a pointer waiting behind another
// too; a script's outcome counts only while no later `hello` went out; shown anyway, the app sends nothing, and a
// `hello` on its way as it falls silent is delivered at once.

import Foundation
import Testing
import WebKit

@testable import PiKit

@Suite(.timeLimit(.minutes(1))) struct HostBridgeTests {
	let pi = Origin(URL(string: "http://127.0.0.1:8789")!)

	/// Whether a main frame of `scheme`, `host` and `port` (as WebKit gives them) is on the origin of `url`.
	private func accepts(_ scheme: String, _ host: String, _ port: Int, _ url: String) -> Bool {
		HostBridge.accepts(
			isMainFrame: true, origin: Origin(scheme: scheme, host: host, port: port), from: Origin(URL(string: url)!))
	}

	@Test func acceptsOnlyTheMainFrameOnThePisOrigin() {
		#expect(
			HostBridge.accepts(
				isMainFrame: true, origin: Origin(scheme: "http", host: "127.0.0.1", port: 8789), from: pi))
		#expect(
			!HostBridge.accepts(
				isMainFrame: false, origin: Origin(scheme: "http", host: "127.0.0.1", port: 8789), from: pi))
		#expect(
			!HostBridge.accepts(
				isMainFrame: true, origin: Origin(scheme: "http", host: "127.0.0.1", port: 8790), from: pi))
		#expect(
			!HostBridge.accepts(
				isMainFrame: true, origin: Origin(scheme: "http", host: "localhost", port: 8789), from: pi))
		#expect(
			!HostBridge.accepts(
				isMainFrame: true, origin: Origin(scheme: "https", host: "127.0.0.1", port: 8789), from: pi))
		#expect(
			!HostBridge.accepts(
				isMainFrame: true, origin: Origin(scheme: "http", host: "127.0.0.1", port: 8789), from: nil))
		#expect(
			!HostBridge.accepts(isMainFrame: true, origin: nil, from: nil), "an opaque frame, before the app connected")
	}

	@Test func aMissingPortIsTheSchemesDefaultOnBothSides() {
		// WebKit gives the scheme's default port as 0 (ERNDL-1088: a remote Pi on https has 443, not 80).
		#expect(accepts("http", "pi.example", 0, "http://pi.example"))
		#expect(accepts("http", "pi.example", 80, "http://pi.example"))
		#expect(accepts("http", "pi.example", 0, "http://pi.example:80"))
		#expect(accepts("https", "pi.example", 0, "https://pi.example"))
		#expect(accepts("https", "pi.example", 443, "https://pi.example"))
		#expect(accepts("https", "pi.example", 0, "https://pi.example:443"))
		#expect(!accepts("https", "pi.example", 80, "https://pi.example"))
		#expect(!accepts("https", "pi.example", 0, "https://pi.example:80"))
		#expect(!accepts("http", "pi.example", 0, "http://pi.example:8789"))
	}

	@Test func theFramesOriginAndThePisCompareAsTheBrowserSerializesThem() {
		// Opus and Astra, review round 30: the frame's own origin was refused for a Pi named in capitals or on IPv6.
		#expect(accepts("https", "pi.example", 0, "https://Pi.Example:443"))
		#expect(accepts("http", "::1", 8080, "http://[::1]:8080"))
		#expect(accepts("http", "[::1]", 8080, "http://[::1]:8080"))
	}

	@Test func readsThePagesMessages() {
		#expect(PageMessage.read(["kind": "hello", "version": 1, "appearance": "dark"]) == .message(.hello(.dark)))
		#expect(
			PageMessage.read(["kind": "appearance", "version": 1, "preference": "system"])
				== .message(.appearance(.system)))
		#expect(PageMessage.read(["kind": "bye", "version": 1]) == .message(.bye))
		#expect(PageMessage.read(["kind": "ready", "version": 1, "sequence": 7]) == .message(.ready(sequence: 7)))
		let answer: [String: Any] = [
			"kind": "pointer", "version": 1, "sequence": 7, "ask": 12,
			"control": ["x": 1000, "y": 4, "width": 120.5, "height": 24],
		]
		#expect(
			PageMessage.read(answer)
				== .message(.pointer(sequence: 7, ask: 12, control: CGRect(x: 1000, y: 4, width: 120.5, height: 24))))
		#expect(
			PageMessage.read(answer.merging(["control": NSNull()]) { $1 })
				== .message(.pointer(sequence: 7, ask: 12, control: nil)))
		// Another version: only hello, whatever else it holds (its shape is that version's).
		#expect(PageMessage.read(["kind": "hello", "version": 2, "more": true]) == .message(.foreignHello(version: 2)))
		#expect(PageMessage.read(["kind": "hello", "version": -1]) == .message(.foreignHello(version: -1)))
		// Lengths in code points, as JSON Schema counts them: 129 characters outside the BMP are 258 UTF-16 units
		// (Astra, review round 29).
		let route = { (key: String, title: String) in
			PageMessage.read(["kind": "route", "version": 1, "key": key, "title": title, "entry": "push"])
		}
		#expect(route("/", String(repeating: "\u{1D11E}", count: 129)) == .message(.route))
		#expect(route("/" + String(repeating: "\u{1D11E}", count: 2_047), "") == .message(.route))
		// Code points, not characters as Swift counts them (Astra, review round 30): e and a combining accent are two.
		#expect(route("/", String(repeating: "e\u{301}", count: 128)) == .message(.route))
		#expect(route("/", String(repeating: "e\u{301}", count: 128) + "e") != .message(.route))
		#expect(route("/" + String(repeating: "\u{1D11E}", count: 2_048), "") != .message(.route))
	}

	@Test func ignoresWhatNamesNoVersionOrKindOfTheAppsQuietly() {
		let ignored: [Any] = [
			"ready",
			["kind": "ready"],
			["kind": "hello", "version": true],
			["kind": "hello", "version": "1"],
			["kind": "hello", "version": 1.5],
			// No safe integer: no version a bridge has.
			["kind": "hello", "version": Double(Int.min)],
			["kind": "hello", "version": 1e300],
			["kind": "bye", "version": 2],
			["kind": "show", "version": 1, "sequence": 1],
			["kind": 1, "version": 1],
		]
		for body in ignored { #expect(PageMessage.read(body) == .ignore, "\(body)") }
	}

	@Test func reportsAKnownKindThatDoesNotFit() {
		let rect: [String: Any] = ["x": 1, "y": 2, "width": 3, "height": 4]
		let ready: [String: Any] = ["kind": "ready", "version": 1, "sequence": 1]
		let answer: [String: Any] = ["kind": "pointer", "version": 1, "sequence": 1, "ask": 1, "control": rect]
		let reported: [[String: Any]] = [
			ready.merging(["sequence": "1"]) { $1 },
			ready.merging(["sequence": true]) { $1 },
			ready.merging(["extra": true]) { $1 },
			answer.filter { $0.key != "ask" },
			answer.filter { $0.key != "control" },
			answer.merging(["ask": NSNull()]) { $1 },
			answer.merging(["ask": -1]) { $1 },
			answer.merging(["ask": 1.5]) { $1 },
			answer.merging(["ask": true]) { $1 },
			answer.merging(["control": rect.merging(["x": "1"]) { $1 }]) { $1 },
			answer.merging(["control": rect.merging(["width": 1e9]) { $1 }]) { $1 },
			answer.merging(["control": rect.merging(["height": true]) { $1 }]) { $1 },
			answer.merging(["control": rect.filter { $0.key != "y" }]) { $1 },
			answer.merging(["control": rect.merging(["z": 1]) { $1 }]) { $1 },
			answer.merging(["control": [rect]]) { $1 },
			["kind": "appearance", "version": 1, "preference": "sepia"],
			["kind": "appearance", "version": 1],
			["kind": "route", "version": 1, "key": String(repeating: "x", count: 2_049), "title": "", "entry": "push"],
		]
		for body in reported {
			guard case .report = PageMessage.read(body) else {
				Issue.record("not reported: \(body)")
				continue
			}
		}
	}

	@Test func theAppsMessagesAreTheSpecsFieldByField() throws {
		var values = SafeAreas()
		values.insets.top = 52
		values.titlebarArea = CGRect(x: 80, y: 0, width: 920, height: 52)
		values.regions = [SafeAreas.Region(id: "window-controls", rect: CGRect(x: 19, y: 19, width: 52, height: 14))]
		let wire =
			#"{"insets":{"top":52,"right":0,"bottom":0,"left":0},"#
			+ #""titlebarArea":{"x":80,"y":0,"width":920,"height":52},"#
			+ #""regions":[{"id":"window-controls","x":19,"y":19,"width":52,"height":14}]}"#
		let expected = try object(wire)
		let hello = try object(HostMessage.hello(sequence: 3, values: values).json)
		#expect(Set(hello.keys) == ["kind", "version", "sequence", "values", "capabilities"])
		#expect(hello["kind"] as? String == "hello" && hello["version"] as? Int == 1 && hello["sequence"] as? Int == 3)
		#expect(hello["capabilities"] as? [String] == ["pointer", "signIn"])
		#expect((hello["values"] as? NSDictionary) == (expected as NSDictionary))
		let change = try object(HostMessage.values(sequence: 4, values: values).json)
		#expect(Set(change.keys) == ["kind", "version", "sequence", "values"])
		#expect(change["kind"] as? String == "values" && change["sequence"] as? Int == 4)
		#expect((change["values"] as? NSDictionary) == (expected as NSDictionary))
		let pointer = try object(HostMessage.pointer(ask: 5, at: CGPoint(x: 10.5, y: 20)).json)
		#expect(Set(pointer.keys) == ["kind", "version", "ask", "at"])
		#expect((pointer["at"] as? NSDictionary) == (["x": 10.5, "y": 20] as NSDictionary))
		let gone = try object(HostMessage.pointer(ask: 6, at: nil).json)
		#expect(gone["at"] is NSNull && gone["ask"] as? Int == 6)
	}

	private func object(_ json: String) throws -> [String: Any] {
		try #require(try JSONSerialization.jsonObject(with: Data(json.utf8)) as? [String: Any])
	}

	@Test @MainActor func messagesWaitingToGoOutKeepNoReleasedPageAlive() {
		// Astra, review round 29: the waiting tasks held the page.
		var configuration = WebPage.Configuration()
		let bridge = HostBridge(configuration: &configuration)
		weak var released: WebPage?
		do {
			let page = WebPage(configuration: configuration)
			released = page
			bridge.page = page
			bridge.origin = URL(string: "http://127.0.0.1:8080")
			var values = SafeAreas()
			bridge.update(values)
			_ = bridge.hello()
			for top in 1...20 {
				values.insets.top = CGFloat(top)
				bridge.update(values)
			}
		}
		// The main actor has not yielded: no message has gone out yet.
		#expect(released == nil)
	}

	@Test @MainActor func theFirstValuesWaitForTheHelloAndEachChangeAndHelloTakeTheNextNumber() {
		var configuration = WebPage.Configuration()
		let bridge = HostBridge(configuration: &configuration)
		#expect(bridge.hello() == nil, "no values yet")
		var values = SafeAreas()
		bridge.update(values)
		#expect(bridge.sequence == 0, "the first values: no document has heard of any")
		#expect(bridge.hello() == 1)
		values.insets.top = 52
		bridge.update(values)
		#expect(bridge.sequence == 2)
		#expect(bridge.hello() == 3)
	}

	@Test @MainActor func aPageOnThePisOriginInAnySpellingIsHeardAndAnswered() async throws {
		// Astra, review round 32: against WebKit's own frame origins and `location.origin`, both ways.
		_ = NSApplication.shared
		let spellings = [
			"http://127.0.0.1:8080", "https://Pi.Example:443", "http://[::1]:8080",
			"https://[2001:0db8:0:0:0:0:0:1]:8443/",
			"http://127.1:8080", "http://127.0.0.1.:8080", "http://[::ffff:192.0.2.128]:8080", "https://pi+dev.example",
			"https://bücher.example",
		]
		for spelling in spellings {
			var configuration = WebPage.Configuration()
			configuration.websiteDataStore = .nonPersistent()
			let bridge = HostBridge(configuration: &configuration)
			let page = WebPage(configuration: configuration)
			let origin = try #require(URL(string: spelling))
			bridge.page = page
			bridge.origin = origin
			var heard: PageMessage?
			bridge.onMessage = { heard = $0 }
			for try await _ in page.load(simulatedRequest: URLRequest(url: origin), responseHTML: "<title>Pi</title>") {
			}
			_ = try await page.callJavaScript(
				"""
				window.answered = false;
				addEventListener('pi-host', (event) => { if (event.detail.kind === 'hello') window.answered = true });
				window.webkit.messageHandlers.piHost.postMessage({ kind: 'hello', version: 1, appearance: 'light' });
				""")
			try await until("the page's hello heard: \(spelling)") { heard == .hello(.light) }
			bridge.update(SafeAreas())
			_ = bridge.hello()
			try await until("the app's hello answered: \(spelling)") {
				try await page.callJavaScript("return window.answered") as? Bool == true
			}
		}
	}

	@Test @MainActor func aPointerWaitingBehindAnotherAsTheAppSignsInAnewGoesNowhere() async throws {
		// Astra, review round 31: the pointer waiting behind the one on its way went out after the sign-in.
		let pi = try TestPi()
		defer { pi.close() }
		_ = NSApplication.shared
		var configuration = WebPage.Configuration()
		configuration.websiteDataStore = .nonPersistent()
		let bridge = HostBridge(configuration: &configuration)
		let page = WebPage(configuration: configuration)
		for try await _ in page.load(pi.origin) {}
		bridge.page = page
		bridge.origin = pi.origin
		bridge.update(SafeAreas())
		_ = try await page.callJavaScript("window.seen = []; addEventListener('pi-host', (e) => seen.push(e.detail))")
		_ = bridge.pointer(CGPoint(x: 10, y: 8))
		_ = bridge.pointer(CGPoint(x: 20, y: 8))
		bridge.origin = nil
		bridge.origin = pi.origin
		// The app's hello after the sign-in goes out; the pointers given before it go nowhere.
		let hello = try #require(bridge.hello())
		try await until("the hello after the sign-in came") {
			try await page.callJavaScript("return seen.some((m) => m.kind === 'hello' && m.sequence === \(hello))")
				as? Bool == true
		}
		let fresh = bridge.pointer(CGPoint(x: 30, y: 8))
		try await until("the pointer after the sign-in came") {
			try await page.callJavaScript("return seen.some((m) => m.kind === 'pointer' && m.ask === \(fresh))")
				as? Bool == true
		}
		#expect(
			try await page.callJavaScript("return seen.filter((m) => m.kind === 'pointer').map((m) => m.ask)") as? [Int]
				== [fresh])
	}

	@Test @MainActor func aScriptsOutcomeCountsOnlyWhileNoLaterHelloWentOutAndShownAnywayNothingGoes() async throws {
		// ERNDL-1185, D1 (Astra, review round 37): a pointer between a failed hello and its fresh one ended the retry.
		let pi = try TestPi()
		defer { pi.close() }
		_ = NSApplication.shared
		var configuration = WebPage.Configuration()
		configuration.websiteDataStore = .nonPersistent()
		let bridge = HostBridge(configuration: &configuration)
		let page = WebPage(configuration: configuration)
		bridge.page = page
		bridge.origin = pi.origin
		for try await _ in page.load(pi.origin) {}
		var outcomes: [ScriptOutcome] = []
		bridge.onScript = { outcomes.append($0) }
		bridge.update(SafeAreas())
		// Two hellos that run: only the latest is delivered (Astra, review round 38).
		_ = bridge.hello()
		_ = bridge.hello()
		try await until("a hello ran") { !outcomes.isEmpty }
		try await Task.sleep(for: .milliseconds(200))
		#expect(outcomes == [.delivered])
		// The page breaks what the app's script uses: a pointer, then a hello, both fail; the pointer's is the
		// hello's to carry.
		_ = try await page.callJavaScript("window.parse = JSON.parse; JSON.parse = () => { throw new Error('broken') }")
		_ = bridge.pointer(CGPoint(x: 10, y: 8))
		_ = bridge.hello()
		try await until("the hello failed") { outcomes.count == 2 }
		_ = bridge.hello()
		try await until("the next hello failed") { outcomes.count == 3 }
		#expect(outcomes == [.delivered, .failed, .failed])
		// Silent (shown anyway): nothing goes out, also what was queued before, and no hello is said; speaking again,
		// only what is sent then (Astra, review rounds 38 and 39).
		_ = try await page.callJavaScript(
			"JSON.parse = window.parse; window.seen = []; "
				+ "addEventListener('pi-host', (e) => { "
				+ "seen.push(e.detail.kind); window.helloTop = e.detail.values?.insets?.top })"
		)
		_ = bridge.hello()
		// Two pointers: the second waits behind the first (Astra, review round 40).
		_ = bridge.pointer(CGPoint(x: 20, y: 8))
		_ = bridge.pointer(CGPoint(x: 25, y: 8))
		var changed = SafeAreas()
		changed.insets.top += 1
		bridge.update(changed)
		bridge.speaks = false
		#expect(bridge.hello() == nil)
		_ = bridge.pointer(CGPoint(x: 30, y: 8))
		// Values changed while silent come with the hello after it, not on their own (Astra, review round 41).
		changed.insets.top += 1
		bridge.update(changed)
		bridge.speaks = true
		let resumed = try #require(bridge.hello())
		try await until("the hello after the silence came") {
			try await page.callJavaScript("return seen.includes('hello')") as? Bool == true
		}
		try await Task.sleep(for: .milliseconds(200))
		#expect(try await page.callJavaScript("return seen") as? [String] == ["hello"], "only hello \(resumed)")
		#expect(
			try await page.callJavaScript("return window.helloTop") as? Double == 2, "the values changed while silent")
		// The hello on its way as the app fell silent, delivered then; the resumed one, delivered as it ran.
		#expect(outcomes == [.delivered, .failed, .failed, .delivered, .delivered], "\(outcomes)")
	}

	@Test @MainActor func aHelloOnItsWayAsTheAppFallsSilentIsDeliveredAtOnceItsOutcomeDropped() async throws {
		// Astra, review round 43: Show anyway between a retry's hello and its outcome left the retry asking.
		let pi = try TestPi()
		defer { pi.close() }
		_ = NSApplication.shared
		var configuration = WebPage.Configuration()
		configuration.websiteDataStore = .nonPersistent()
		let bridge = HostBridge(configuration: &configuration)
		let page = WebPage(configuration: configuration)
		bridge.page = page
		bridge.origin = pi.origin
		for try await _ in page.load(pi.origin) {}
		var outcomes: [ScriptOutcome] = []
		bridge.onScript = { outcomes.append($0) }
		bridge.update(SafeAreas())
		// It would fail: the page broke what the app's script uses.
		_ = try await page.callJavaScript("window.parse = JSON.parse; JSON.parse = () => { throw new Error('broken') }")
		_ = try #require(bridge.hello())
		bridge.speaks = false
		#expect(outcomes == [.delivered])
		try await Task.sleep(for: .milliseconds(300))
		#expect(outcomes == [.delivered], "its own outcome dropped")
		// One whose script runs as the app falls silent: its failure after that is dropped too (Astra, review rounds 44
		// and 45). The script waits in the page on a request the Pi holds, recorded as it arrives.
		bridge.speaks = true
		pi.hold(true)
		defer { pi.hold(false) }
		_ = try await page.callJavaScript(
			"""
			JSON.parse = () => {
				const held = new XMLHttpRequest();
				held.open("GET", "/held-in-script", false);
				held.send();
				throw new Error("broken");
			};
			""")
		_ = try #require(bridge.hello())
		try await until("the hello's script runs") { pi.pages.contains("/held-in-script") }
		bridge.speaks = false
		#expect(outcomes == [.delivered, .delivered])
		pi.hold(false)
		// Drained with a message that is no `hello` (a new one would drop the old outcome by itself).
		_ = try await page.callJavaScript(
			"JSON.parse = window.parse; window.kinds = []; "
				+ "addEventListener('pi-host', (e) => kinds.push(e.detail.kind))"
		)
		bridge.speaks = true
		var changed = SafeAreas()
		changed.insets.top = 7
		bridge.update(changed)
		try await until("the values came") {
			try await page.callJavaScript("return kinds.includes('values')") as? Bool == true
		}
		#expect(outcomes == [.delivered, .delivered], "its failure dropped")
		// Falling silent with none on its way reports nothing.
		bridge.speaks = true
		bridge.speaks = false
		#expect(outcomes == [.delivered, .delivered])
	}

	@Test @MainActor func aMessageWaitingAsTheAppSignsInAnewGoesNowhere() async throws {
		// Astra, review round 30: one queued before the sign-in went out after it.
		let pi = try TestPi()
		defer { pi.close() }
		_ = NSApplication.shared
		var configuration = WebPage.Configuration()
		configuration.websiteDataStore = .nonPersistent()
		let bridge = HostBridge(configuration: &configuration)
		let page = WebPage(configuration: configuration)
		bridge.page = page
		bridge.origin = pi.origin
		for try await _ in page.load(pi.origin) {}
		_ = try await page.callJavaScript(
			"window.seen = []; "
				+ "addEventListener('pi-host', (event) => { "
				+ "if (event.detail.kind === 'hello') seen.push(event.detail.sequence) })"
		)
		bridge.update(SafeAreas())
		_ = bridge.hello()
		// Signed in anew to the same Pi before the message went out.
		bridge.origin = nil
		bridge.origin = pi.origin
		let next = try #require(bridge.hello())
		try await until("the hello after the sign-in came") {
			try await page.callJavaScript("return seen.includes(\(next))") as? Bool == true
		}
		#expect(try await page.callJavaScript("return seen") as? [Int] == [next])
	}
}
