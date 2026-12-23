import Foundation
import Testing

@testable import PiCore

@Suite @MainActor struct NativeWireTests {
	@Test func `a message every host has goes to the shared reader`() {
		guard case .other = NativePageMessage.read(["kind": "bye", "version": 1]) else {
			Issue.record("bye was taken")
			return
		}
	}

	@Test func `the app's hello names the phone's capabilities and keeps its values`() throws {
		let hello = HostMessage.hello(sequence: 3, values: SafeAreas())
		let message = try Self.object(hello.phoneJSON)
		#expect(message["capabilities"] as? [String] == NativeHostMessage.capabilities)
		#expect(message["sequence"] as? Int == 3)
		#expect(message["values"] as? NSDictionary == (try Self.object(hello.json)["values"] as? NSDictionary))
	}

	@Test func `the phone's messages count only in a visit the app answered and speaks in`() throws {
		let origin = try #require(URL(string: "http://127.0.0.1:4100"))
		func loading(_ bridge: WindowState.Loading.Bridge, document: Bool = true) -> WindowState {
			.loading(WindowState.Loading(origin: origin, document: document, bridge: bridge))
		}
		func shown(_ bridge: WindowState.Shown.Bridge) -> WindowState {
			.shown(WindowState.Shown(origin: origin, bridge: bridge))
		}
		#expect(loading(.asking(1)).isAnswered)
		#expect(shown(.asked(1)).isAnswered)
		#expect(!loading(.asking(1), document: false).isAnswered)
		#expect(!loading(.speaking(latestHello: 1)).isAnswered)
		#expect(!loading(.silent).isAnswered)
		#expect(!shown(.silent(latestHello: 1)).isAnswered)
		#expect(!WindowState.signedOut(origin: origin).isAnswered)
	}

	@Test(arguments: [PageMessage.bye, .foreignHello])
	func `a page whose bridge ended is not answered`(_ message: PageMessage) throws {
		let origin = try #require(URL(string: "http://127.0.0.1:4100"))
		var machine = WindowMachine(
			.shown(WindowState.Shown(origin: origin, bridge: .asked(1))), recovered: false)
		_ = machine.take(message == .bye ? .bye : .foreignHello)
		#expect(!machine.state.isAnswered)
	}

	private static func object(_ json: String) throws -> [String: Any] {
		try #require(try JSONSerialization.jsonObject(with: Data(json.utf8)) as? [String: Any])
	}
}
