// The host bridge's wire format (HostBridgeWire.swift), beyond the shared cases (ConformanceTests.swift), the files a
// drag carries (`drag`, `download`, `over`, `drop`) among them. The page's
// messages are given as JSON, which Foundation reads into the values WebKit gives (`NSNumber`, a Bool among them,
// `NSNull`, dictionaries and arrays).

import CoreGraphics
import Foundation
import Testing

@testable import PiCore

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
		(
			#"{"kind":"drag","version":1,"files":[{"file":"1.1","name":"notes.md"},{"file":"1.2","name":"e\u0301.txt"}]}"#,
			.drag(files: [DraggedFile(file: "1.1", name: "notes.md"), DraggedFile(file: "1.2", name: "e\u{301}.txt")])
		),
		(
			#"{"kind":"download","version":1,"ask":2,"url":"http://127.0.0.1:4000/x/a?s=1"}"#,
			.download(ask: 2, url: "http://127.0.0.1:4000/x/a?s=1")
		),
		(#"{"kind":"download","version":1,"ask":2,"url":null}"#, .download(ask: 2, url: nil)),
		// A name's length in code points: 255 characters outside the BMP are 510 UTF-16 units.
		(
			drag(name: String(repeating: "\u{1D11E}", count: 255)),
			.drag(files: [DraggedFile(file: "1", name: String(repeating: "\u{1D11E}", count: 255))])
		),
		// Another version: only hello, whatever else it holds (its shape is that version's).
		(#"{"kind":"hello","version":2,"more":true}"#, .foreignHello),
		(#"{"kind":"hello","version":-1}"#, .foreignHello),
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
		drag(name: "a/b"),
		drag(name: ".."),
		drag(name: "."),
		drag(name: ""),
		drag(name: String(repeating: "n", count: 256)),
		#"{"kind":"drag","version":1,"files":[{"file":"1","name":"a\u0000b"}]}"#,
		#"{"kind":"drag","version":1,"files":[]}"#,
		#"{"kind":"drag","version":1,"files":[{"file":"1","name":"a","size":1}]}"#,
		#"{"kind":"drag","version":1,"files":[{"file":"","name":"a"}]}"#,
		#"{"kind":"download","version":1,"ask":2,"url":""}"#,
		#"{"kind":"download","version":1,"ask":2,"url":3}"#,
		#"{"kind":"download","version":1,"url":null}"#,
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

	/// A `drag` of the app's version of one file named `name`, as JSON.
	private static func drag(name: String) -> String {
		#"{"kind":"drag","version":1,"files":[{"file":"1","name":"\#(name)"}]}"#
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
			+ #""titlebarArea":{"x":80,"y":0,"width":920,"height":52},"titlebarAreaInsetRight":0,"#
			+ #""regions":[{"id":"window-controls","x":19,"y":19,"width":52,"height":14}]}"#
		let expected = try object(wire)
		let hello = try object(HostMessage.hello(sequence: 3, values: values).json)
		#expect(Set(hello.keys) == ["kind", "version", "sequence", "values", "capabilities"])
		#expect(hello["kind"] as? String == "hello")
		#expect(hello["version"] as? Int == 1)
		#expect(hello["sequence"] as? Int == 3)
		#expect(hello["capabilities"] as? [String] == ["pointer", "signIn", "fileDrag", "route"])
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
		let download = try object(HostMessage.download(ask: 7, file: "2.1").json)
		#expect(Set(download.keys) == ["kind", "version", "ask", "file"])
		#expect(download["kind"] as? String == "download")
		#expect(download["ask"] as? Int == 7)
		#expect(download["file"] as? String == "2.1")
		let over = try object(HostMessage.over(at: CGPoint(x: 12, y: 30.5)).json)
		#expect(Set(over.keys) == ["kind", "version", "at"])
		#expect((over["at"] as? NSDictionary) == (["x": 12, "y": 30.5] as NSDictionary))
		let left = try object(HostMessage.over(at: nil).json)
		#expect(left["at"] is NSNull)
		let drop = try object(HostMessage.drop(at: CGPoint(x: 1, y: 2)).json)
		#expect(Set(drop.keys) == ["kind", "version", "at"])
		#expect(drop["kind"] as? String == "drop")
		#expect((drop["at"] as? NSDictionary) == (["x": 1, "y": 2] as NSDictionary))
		let navigate = try object(HostMessage.navigate(key: "/").json)
		#expect(Set(navigate.keys) == ["kind", "version", "key", "entry"])
		#expect(navigate["kind"] as? String == "navigate")
		#expect(navigate["key"] as? String == "/")
		#expect(navigate["entry"] as? String == "push")
	}

	/// The JSON object `json`.
	private func object(_ json: String) throws -> [String: Any] {
		try #require(try JSONSerialization.jsonObject(with: Data(json.utf8)) as? [String: Any])
	}
}
