import CoreGraphics
import Foundation
import Testing

@testable import PiCore

extension ConformanceTests {
	@Test(arguments: try await ConformanceTests.cases("nativePageMessages"))
	func `the app reads each message of the phone as the case expects`(_ testCase: Case) throws {
		let object = try Self.object(testCase, in: "nativePageMessages")
		let reading = NativePageMessage.read(try #require(object["message"]))
		let read =
			switch reading {
			case .message: "take"
			case .other: "ignore"
			case .report: "report"
			}
		#expect(read == (try #require(object["expect"] as? String)), "\(reading)")
	}

	@Test(arguments: try await ConformanceTests.cases("hostMessages", where: { ConformanceTests.isSent($0) }))
	func `the app writes each message it sends as the page takes it`(_ testCase: Case) throws {
		try Self.expectWritten(testCase, in: "hostMessages")
	}

	@Test(arguments: try await ConformanceTests.cases("nativeHostMessages", where: { ConformanceTests.isSent($0) }))
	func `the app writes each message of the phone as the page takes it`(_ testCase: Case) throws {
		try Self.expectWritten(testCase, in: "nativeHostMessages")
	}

	@Test func `a key is the page's own route as the spec has it`() throws {
		let keys = try #require(try Self.list("routeKeys"))
		#expect(!keys.isEmpty)
		for object in keys {
			let key = try #require(object["key"] as? String)
			#expect(isRouteKey(key) == (try #require(object["own"] as? Bool)), "\(key.debugDescription)")
		}
	}

	/// Whether this app can send the message `object`.
	///
	/// The lists also hold the Mac's pointer and drags, a link base, other versions, and wrong shapes.
	nonisolated private static func isSent(_ object: [String: Any]) -> Bool {
		guard object["expect"] as? String == "take", let message = object["message"] as? [String: Any]
		else { return false }
		switch message["kind"] as? String {
		case "hello", "values": return (message["values"] as? [String: Any])?["linkBase"] == nil
		case "navigate": return message["entry"] as? String == "push"
		case "key", "compose", "discard": return true
		default: return false
		}
	}

	/// Expects the app to write the message of `testCase` as the case has it.
	///
	/// Two values are not compared. Each host names its own capabilities in `hello`, and the cases leave out the
	/// titlebar area's distance from the right edge.
	private static func expectWritten(_ testCase: Case, in list: String) throws {
		var expected = try #require(try object(testCase, in: list)["message"] as? [String: Any])
		let data = Data(try written(expected).utf8)
		var sent = try #require(try JSONSerialization.jsonObject(with: data) as? [String: Any])
		if sent["kind"] as? String == "hello" {
			#expect(sent["capabilities"] as? [String] == NativeHostMessage.capabilities)
			sent["capabilities"] = nil
			expected["capabilities"] = nil
		}
		if var values = sent["values"] as? [String: Any] {
			values["titlebarAreaInsetRight"] = nil
			sent["values"] = values
		}
		#expect(sent as NSDictionary == expected as NSDictionary)
	}

	private static func written(_ message: [String: Any]) throws -> String {
		switch try #require(message["kind"] as? String) {
		case "hello":
			return HostMessage.hello(
				sequence: try #require(message["sequence"] as? Int), values: try areas(message["values"])
			).phoneJSON
		case "values":
			return HostMessage.values(
				sequence: try #require(message["sequence"] as? Int), values: try areas(message["values"])
			).phoneJSON
		case "navigate":
			return HostMessage.navigate(key: try #require(message["key"] as? String)).phoneJSON
		case "key":
			return NativeHostMessage.key(id: try #require(message["id"] as? String)).json
		case "discard":
			return NativeHostMessage.discard(id: try #require(message["id"] as? String)).json
		case "compose":
			let files = try (message["files"] as? [[String: Any]] ?? []).map { file in
				ComposeFile(
					name: try #require(file["name"] as? String), type: try #require(file["type"] as? String),
					data: try #require(file["data"] as? String))
			}
			return NativeHostMessage.compose(
				id: try #require(message["id"] as? String), text: message["text"] as? String, files: files
			).json
		case let kind:
			throw FixtureError(description: "a message this app does not send: \(kind)")
		}
	}

	private static func areas(_ value: Any?) throws -> SafeAreas {
		let values = try #require(value as? [String: Any])
		let insets = try #require(values["insets"] as? [String: Double])
		var areas = SafeAreas()
		areas.insets.top = try #require(insets["top"])
		areas.insets.right = try #require(insets["right"])
		areas.insets.bottom = try #require(insets["bottom"])
		areas.insets.left = try #require(insets["left"])
		areas.titlebarArea = try #require(HostBridgeWire.rect(values["titlebarArea"]))
		areas.regions = try #require(values["regions"] as? [[String: Any]]).map { region in
			var box = region
			let id = try #require(box.removeValue(forKey: "id") as? String)
			return SafeAreas.Region(id: id, rect: try #require(HostBridgeWire.rect(box)))
		}
		return areas
	}
}
