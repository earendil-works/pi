// The host bridge's wire format (HostBridgeWire.swift), beyond the shared cases (ConformanceTests.swift): the page's
// messages are read version first, a Bool or a text no number, objects closed down to a control's box, lengths of
// texts in code points; another version's `hello` is foreign, anything else of it ignored quietly, a kind the spec does
// not name too, and a known kind that does not fit reported; the app's messages are the spec's, field by field. The
// page's messages are given as JSON, which Foundation reads into the values WebKit gives (`NSNumber`, a Bool among
// them, `NSNull`, dictionaries and arrays).

import CoreGraphics
import Foundation
import Testing

@testable import PiKit

struct HostBridgeWireTests {
	@Test(arguments: [
		(#"{"kind":"hello","version":1,"appearance":"dark"}"#, PageMessage.hello(.dark)),
		(#"{"kind":"appearance","version":1,"preference":"system"}"#, .appearance(.system)),
		(#"{"kind":"bye","version":1}"#, .bye),
		(#"{"kind":"ready","version":1,"sequence":7}"#, .ready(sequence: 7)),
		(
			#"{"kind":"pointer","version":1,"sequence":7,"ask":12,"#
				+ #""control":{"x":1000,"y":4,"width":120.5,"height":24}}"#,
			.pointer(sequence: 7, ask: 12, control: CGRect(x: 1000, y: 4, width: 120.5, height: 24))
		),
		(
			#"{"kind":"pointer","version":1,"sequence":7,"ask":12,"control":null}"#,
			.pointer(sequence: 7, ask: 12, control: nil)
		),
		(#"{"kind":"signedOut","version":1,"sequence":3}"#, .signedOut(sequence: 3)),
		// Another version: only hello, whatever else it holds (its shape is that version's).
		(#"{"kind":"hello","version":2,"more":true}"#, .foreignHello(version: 2)),
		(#"{"kind":"hello","version":-1}"#, .foreignHello(version: -1)),
		// Lengths in code points, as JSON Schema counts them: 129 characters outside the BMP are 258 UTF-16 units.
		(route(key: "/", title: String(repeating: "\u{1D11E}", count: 129)), .route),
		(route(key: "/" + String(repeating: "\u{1D11E}", count: 2_047), title: ""), .route),
		// Code points, not characters as Swift counts them: e and a combining accent are two.
		(route(key: "/", title: String(repeating: "e\u{301}", count: 128)), .route),
	])
	func `a message of the app's version is taken as the spec has it`(json: String, message: PageMessage) throws {
		#expect(PageMessage.read(try Self.body(json)) == .message(message))
	}

	@Test(arguments: [
		#""ready""#,
		#"{"kind":"ready"}"#,
		#"{"kind":"hello","version":true}"#,
		#"{"kind":"hello","version":"1"}"#,
		#"{"kind":"hello","version":1.5}"#,
		// No safe integer: no version a bridge has.
		#"{"kind":"hello","version":-9.223372036854775808e18}"#,
		#"{"kind":"hello","version":1e300}"#,
		#"{"kind":"bye","version":2}"#,
		#"{"kind":"show","version":1,"sequence":1}"#,
		#"{"kind":1,"version":1}"#,
	])
	func `what names no version or kind of the app's is ignored quietly`(json: String) throws {
		#expect(PageMessage.read(try Self.body(json)) == .ignore)
	}

	@Test(arguments: [
		#"{"kind":"ready","version":1,"sequence":"1"}"#,
		#"{"kind":"ready","version":1,"sequence":true}"#,
		#"{"kind":"ready","version":1,"sequence":1,"extra":true}"#,
		#"{"kind":"pointer","version":1,"sequence":1,"control":{"x":1,"y":2,"width":3,"height":4}}"#,
		#"{"kind":"pointer","version":1,"sequence":1,"ask":1}"#,
		#"{"kind":"pointer","version":1,"sequence":1,"ask":null,"control":{"x":1,"y":2,"width":3,"height":4}}"#,
		#"{"kind":"pointer","version":1,"sequence":1,"ask":-1,"control":{"x":1,"y":2,"width":3,"height":4}}"#,
		#"{"kind":"pointer","version":1,"sequence":1,"ask":1.5,"control":{"x":1,"y":2,"width":3,"height":4}}"#,
		#"{"kind":"pointer","version":1,"sequence":1,"ask":true,"control":{"x":1,"y":2,"width":3,"height":4}}"#,
		#"{"kind":"pointer","version":1,"sequence":1,"ask":1,"control":{"x":"1","y":2,"width":3,"height":4}}"#,
		#"{"kind":"pointer","version":1,"sequence":1,"ask":1,"control":{"x":1,"y":2,"width":1e9,"height":4}}"#,
		#"{"kind":"pointer","version":1,"sequence":1,"ask":1,"control":{"x":1,"y":2,"width":3,"height":true}}"#,
		#"{"kind":"pointer","version":1,"sequence":1,"ask":1,"control":{"x":1,"width":3,"height":4}}"#,
		#"{"kind":"pointer","version":1,"sequence":1,"ask":1,"control":{"x":1,"y":2,"width":3,"height":4,"z":1}}"#,
		#"{"kind":"pointer","version":1,"sequence":1,"ask":1,"control":[{"x":1,"y":2,"width":3,"height":4}]}"#,
		#"{"kind":"appearance","version":1,"preference":"sepia"}"#,
		#"{"kind":"appearance","version":1}"#,
		route(key: String(repeating: "x", count: 2_049), title: ""),
		route(key: "/" + String(repeating: "\u{1D11E}", count: 2_048), title: ""),
		route(key: "/", title: String(repeating: "e\u{301}", count: 128) + "e"),
	])
	func `a known kind that does not fit is reported`(json: String) throws {
		let reading = PageMessage.read(try Self.body(json))
		guard case .report = reading else {
			Issue.record("not reported: \(reading)")
			return
		}
	}

	/// A `route` of the app's version with `key` and `title`, as JSON.
	private static func route(key: String, title: String) -> String {
		#"{"kind":"route","version":1,"key":"\#(key)","title":"\#(title)","entry":"push"}"#
	}

	/// The page's message `json` as WebKit gives it.
	private static func body(_ json: String) throws -> Any {
		try JSONSerialization.jsonObject(with: Data(json.utf8), options: .fragmentsAllowed)
	}

	@Test(arguments: [
		("1", 1.0), ("-0.5", -0.5), ("1e300", 1e300), ("true", nil), ("false", nil), (#""1""#, nil), ("null", nil),
	])
	func `a JSON number is read as a number, a Bool or a text as none`(json: String, number: Double?) throws {
		#expect(HostBridgeWire.number(try Self.body(json)) == number)
	}

	@Test func `the app's messages are the spec's field by field`() throws {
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
		#expect(hello["kind"] as? String == "hello")
		#expect(hello["version"] as? Int == 1)
		#expect(hello["sequence"] as? Int == 3)
		#expect(hello["capabilities"] as? [String] == ["pointer", "signIn"])
		#expect((hello["values"] as? NSDictionary) == (expected as NSDictionary))
		let change = try object(HostMessage.values(sequence: 4, values: values).json)
		#expect(Set(change.keys) == ["kind", "version", "sequence", "values"])
		#expect(change["kind"] as? String == "values")
		#expect(change["sequence"] as? Int == 4)
		#expect((change["values"] as? NSDictionary) == (expected as NSDictionary))
		let pointer = try object(HostMessage.pointer(ask: 5, at: CGPoint(x: 10.5, y: 20)).json)
		#expect(Set(pointer.keys) == ["kind", "version", "ask", "at"])
		#expect((pointer["at"] as? NSDictionary) == (["x": 10.5, "y": 20] as NSDictionary))
		let gone = try object(HostMessage.pointer(ask: 6, at: nil).json)
		#expect(gone["at"] is NSNull)
		#expect(gone["ask"] as? Int == 6)
	}

	/// The JSON object `json`.
	private func object(_ json: String) throws -> [String: Any] {
		try #require(try JSONSerialization.jsonObject(with: Data(json.utf8)) as? [String: Any])
	}
}
