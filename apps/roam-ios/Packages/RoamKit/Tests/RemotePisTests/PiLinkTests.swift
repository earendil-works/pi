import Foundation
import Testing

@testable import RemotePis

@Suite("Links")
struct PiLinkTests {
	private let configuration = RemotePisConfiguration(
		gateway: URL(string: "https://radius.example")!, shell: URL(string: "https://shell.example")!,
		scheme: "pi-roam-ios-prototype", keychainService: "none", folder: .temporaryDirectory)
	private let token = "0a0b.abcdefghijklmnopqrstuv"
	private let server = "0a0b0c0d-1111-4111-8111-000000000001"

	private func read(_ text: String) throws(RemoteFailure) -> PiLink {
		try PiLink(text, configuration: configuration)
	}

	@Test("a one-time link, an owner's, an invite's, also under the old prefix")
	func signIns() throws {
		let origin = URL(string: "https://pi.example:8443")!
		#expect(
			try read("https://pi.example:8443/_pi-roam/sign-in/link/#\(token)")
				== .signIn(.device, origin: origin, path: "/_pi-roam/sign-in/link/", token: token))
		#expect(
			try read("https://pi.example:8443/_p4/sign-in/owner/#abcdefghijklmnopqrstuv")
				== .signIn(.owner, origin: origin, path: "/_p4/sign-in/owner/", token: "abcdefghijklmnopqrstuv"))
		#expect(
			try read("https://pi.example:8443/_pi-roam/invite/\(token)")
				== .signIn(.invite, origin: origin, path: "/_pi-roam/invite/", token: token))
	}

	@Test("found in a message, without its scheme, and around the app's own link")
	func around() throws {
		let link = "https://pi.example/_pi-roam/invite/#\(token)"
		let expected = try read(link)
		#expect(try read("Join my Pi:\n<\(link)>, see you there") == expected)
		#expect(try read("pi.example/_pi-roam/invite/#\(token)") == expected)
		let encoded = link.addingPercentEncoding(withAllowedCharacters: .alphanumerics)!
		#expect(try read("pi-roam-ios-prototype://add?link=\(encoded)") == expected)
	}

	@Test("Radius's: an invite, a Pi's page")
	func radius() throws {
		let invite = "https://shell.example/j/h4ndl3/\(token)"
		#expect(try read(invite) == .radiusInvite(URL(string: invite)!))
		#expect(
			try read("https://shell.example/pi/acme/\(server)/at/w/x?app=pi.coding.app")
				== .radiusPi(organization: "acme", server: server, route: "/at/w/x?app=pi.coding.app"))
		#expect(
			try read("https://shell.example/pi/acme/\(server)")
				== .radiusPi(organization: "acme", server: server, route: "/"))
	}

	@Test("an address without a sign-in is a page")
	func pages() throws {
		#expect(
			try read("http://10.0.0.5:4100/at/w/x")
				== .page(origin: URL(string: "http://10.0.0.5:4100")!, route: "/at/w/x"))
	}

	@Test(
		"refused",
		arguments: [
			"", "hello", "ftp://pi.example/", "https://user:secret@pi.example/_pi-roam/invite/#0123456789abcdef",
			"https://pi.example/_pi-roam/sign-in/link/#short", "https://pi.example/_pi-roam/sign-in/link/",
			"https://pi.example/_pi-roam/invite/#0123456789<script>", "pi-roam-ios-prototype://add?link=javascript:1",
			"pi-roam-ios-prototype://open/x",
		])
	func refused(_ text: String) {
		#expect(throws: RemoteFailure.notALink) { try read(text) }
	}

	@Test(
		"plain http is refused",
		arguments: [
			"http://pi.local", "http://10.0.0.5:4100", "http://127.example.test", "http://localhost.example",
			"http://pi:4100",
		])
	func plainHTTP(_ origin: String) throws {
		let host = String(origin.dropFirst("http://".count))
		#expect(try read("\(origin)/_pi-roam/invite/#\(token)").refusal == .notEncrypted(host: host))
		#expect(try read("\(origin)/at/w/x").refusal == .notEncrypted(host: host))
	}

	@Test(
		"https is not, nor http on this device",
		arguments: ["https://pi.example", "http://localhost:4100", "http://127.0.0.1:4100", "http://[::1]:4100"])
	func encrypted(_ origin: String) throws {
		#expect(try read("\(origin)/_pi-roam/invite/#\(token)").refusal == nil)
	}

	@Test("a Pi kept from a plain http address is not asked either")
	func kept() async throws {
		let origin = try #require(URL(string: "http://pi.local:4100"))
		await #expect(throws: RemoteFailure.notEncrypted(host: "pi.local:4100")) {
			_ = try await LinkSignIn(origin: origin).check("token")
		}
	}
}
