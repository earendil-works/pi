// The host bridge's wire format both ways (ERNDL-1474, the one spec every host implements; the page's side and the
// wire format: `apps/p4/plugins/host-bridge/spec/schemas.ts`): what the page tells the app and what the app tells the
// page, with the values both carry.
//
// - The page's messages are read as the spec says (`PageMessage.read`): `version` first; in another version only a
//   `hello` counts (the page speaks a bridge the app does not), anything else is ignored quietly, as is a kind the spec
//   does not name; a known kind that does not fit is ignored and reported. Objects are closed, down to a control's
//   box; a Bool or a text is no number; lengths of texts are counted in code points.
// - The app's messages carry the bridge's version: its `hello` with its values, numbered, and the capabilities it
//   speaks (`pointer`, `signIn`); a change of the values as `values`; the pointer in the titlebar area as `pointer`.
// - Numbers from JSON are read once (`HostBridgeWire.number`), here and for the command channel's answers
//   (CommandChannel.swift).

import CoreGraphics
import Foundation

/// The bridge's version and its values on the wire, as the page side's schemas have them (`spec/schemas.ts`).
enum HostBridgeWire {
	/// The bridge's version the app speaks: in every message it sends, and the one it takes (`VERSION` in
	/// spec/wire.ts).
	static let version = 1

	/// The largest number the bridge takes: 2^53 - 1.
	static let maxSequence = (1 << 53) - 1

	/// A values number as the bridge has it: an integer from 0 to 2^53 - 1.
	static func sequence(_ value: Any?) -> Int? {
		guard let number = number(value), let sequence = Int(exactly: number), sequence >= 0, sequence <= maxSequence
		else { return nil }
		return sequence
	}

	/// A box as the bridge has it: a closed object of four lengths.
	static func rect(_ value: Any?) -> CGRect? {
		guard let rect = value as? [String: Any], rect.count == 4, let x = length(rect["x"]), let y = length(rect["y"]),
			let width = length(rect["width"]), let height = length(rect["height"])
		else { return nil }
		return CGRect(x: x, y: y, width: width, height: height)
	}

	/// A length as the bridge has it: a number from 0 to 100,000.
	static func length(_ value: Any?) -> CGFloat? {
		guard let length = number(value) else { return nil }
		return length.isFinite && length >= 0 && length <= 100_000 ? CGFloat(length) : nil
	}

	/// A preference as the bridge has it.
	static func appearance(_ value: Any?) -> Appearance? {
		(value as? String).flatMap(Appearance.init(rawValue:))
	}

	/// A JSON number, as Foundation's and WebKit's readers give one; none for anything else.
	///
	/// They give numbers as `NSNumber`, and a Bool is one too, but no number (else `true` would read as 1).
	static func number(_ value: Any?) -> Double? {
		guard let number = value as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID() else { return nil }
		return number.doubleValue
	}
}

/// The page's light or dark preference: the system's scheme, or one forced.
enum Appearance: String, Equatable {
	case system, light, dark
}

/// What the page tells the app.
enum PageMessage: Equatable {
	/// The bridge started in this document, in the app's version, with the page's preference.
	case hello(Appearance)
	/// A bridge in another version (`version`) started in this document: it speaks nothing the app does.
	case foreignHello(version: Int)
	/// The values numbered `sequence` (or newer) are applied and a frame with them is on screen.
	case ready(sequence: Int)
	/// The page's preference changed.
	case appearance(Appearance)
	/// This document's bridge ends: the document is going away, or the bridge stopped.
	case bye
	/// At the point of the app's pointer numbered `ask`, the page has the control whose box is `control`, or none; with
	/// the values numbered `sequence`.
	case pointer(sequence: Int, ask: Int, control: CGRect?)
	/// The page's route (the capability `route`, which the app does not speak: read as the spec has it, then dropped).
	case route
	/// The page has no sign-in (the capability `signIn`), in answer to the app's `hello` numbered `sequence`: its
	/// `ready` after it does not uncover it.
	case signedOut(sequence: Int)
}

/// How the app takes what the page posted (ERNDL-1474, section 8): a message, or nothing, quietly or reported.
enum PageReading: Equatable {
	/// A message the app takes.
	case message(PageMessage)
	/// Another version's message (but `hello`), or a kind the spec does not name.
	case ignore
	/// A kind the spec names that does not fit, and why.
	case report(String)
}

extension PageMessage {
	/// How the app takes `body`, whatever the page posted (a trust boundary).
	///
	/// The version is read first: in another one only `hello` counts, whatever else it holds (its shape is that
	/// version's); in the app's, objects are closed, as the bridge's are.
	static func read(_ body: Any) -> PageReading {
		guard let message = body as? [String: Any] else { return .ignore }
		let kind = message["kind"] as? String
		guard let version = HostBridgeWire.number(message["version"]), version == Double(HostBridgeWire.version) else {
			// `Number.isSafeInteger` of the page side's reader.
			if kind == "hello", let version = HostBridgeWire.number(message["version"]),
				let integer = Int(exactly: version), integer.magnitude <= UInt(HostBridgeWire.maxSequence)
			{
				return .message(.foreignHello(version: integer))
			}
			return .ignore
		}
		guard let kind, let fields = Self.fields[kind] else { return .ignore }
		guard Set(message.keys) == fields else { return .report("\(kind): its fields are \(fields.sorted())") }
		switch kind {
		case "hello":
			guard let appearance = HostBridgeWire.appearance(message["appearance"]) else {
				return .report("hello: no appearance")
			}
			return .message(.hello(appearance))
		case "ready":
			guard let sequence = HostBridgeWire.sequence(message["sequence"]) else {
				return .report("ready: no sequence")
			}
			return .message(.ready(sequence: sequence))
		case "appearance":
			guard let preference = HostBridgeWire.appearance(message["preference"]) else {
				return .report("appearance: no preference")
			}
			return .message(.appearance(preference))
		case "bye":
			return .message(.bye)
		case "pointer":
			return pointer(message)
		case "signedOut":
			guard let sequence = HostBridgeWire.sequence(message["sequence"]) else {
				return .report("signedOut: no sequence")
			}
			return .message(.signedOut(sequence: sequence))
		default:
			return route(message)
		}
	}

	/// The fields of each kind the spec names, `kind` and `version` among them.
	private static let fields: [String: Set<String>] = [
		"hello": ["kind", "version", "appearance"],
		"ready": ["kind", "version", "sequence"],
		"appearance": ["kind", "version", "preference"],
		"bye": ["kind", "version"],
		"pointer": ["kind", "version", "sequence", "ask", "control"],
		"route": ["kind", "version", "key", "title", "entry"],
		"signedOut": ["kind", "version", "sequence"],
	]

	private static func pointer(_ message: [String: Any]) -> PageReading {
		guard let sequence = HostBridgeWire.sequence(message["sequence"]),
			let ask = HostBridgeWire.sequence(message["ask"])
		else {
			return .report("pointer: no sequence or ask")
		}
		if message["control"] is NSNull { return .message(.pointer(sequence: sequence, ask: ask, control: nil)) }
		guard let control = HostBridgeWire.rect(message["control"]) else { return .report("pointer: no control") }
		return .message(.pointer(sequence: sequence, ask: ask, control: control))
	}

	/// A route by its shape, as the page side's reader has it (no route-key rule: the app speaks no `route`): a key of
	/// 1 to 2,048 characters, a title of at most 256, how the history changed.
	///
	/// Characters as JSON Schema counts them, code points (pi-schema's `codePoints`).
	private static func route(_ message: [String: Any]) -> PageReading {
		guard let key = message["key"] as? String, (1...2_048).contains(key.unicodeScalars.count),
			let title = message["title"] as? String, title.unicodeScalars.count <= 256,
			let entry = message["entry"] as? String, ["push", "replace"].contains(entry)
		else { return .report("route: no key, title or entry") }
		return .message(.route)
	}
}

/// What the app tells the page.
enum HostMessage: Encodable, Equatable {
	/// The app's values, numbered `sequence`, and the capabilities it speaks: it asks for `ready`.
	case hello(sequence: Int, values: SafeAreas)
	/// The values changed; not answered.
	case values(sequence: Int, values: SafeAreas)
	/// The pointer in the titlebar area at `at`, or gone (`nil`), numbered `ask`.
	case pointer(ask: Int, at: CGPoint?)

	/// The capabilities the app speaks: the pointer in the titlebar area, and signing the person in (a page with no
	/// sign-in says `signedOut`).
	static let capabilities = ["pointer", "signIn"]

	private enum Keys: String, CodingKey { case kind, version, sequence, values, capabilities, ask, at, x, y }

	func encode(to encoder: any Encoder) throws {
		var container = encoder.container(keyedBy: Keys.self)
		try container.encode(HostBridgeWire.version, forKey: .version)
		switch self {
		case .hello(let sequence, let values):
			try container.encode("hello", forKey: .kind)
			try container.encode(sequence, forKey: .sequence)
			try container.encode(values, forKey: .values)
			try container.encode(Self.capabilities, forKey: .capabilities)
		case .values(let sequence, let values):
			try container.encode("values", forKey: .kind)
			try container.encode(sequence, forKey: .sequence)
			try container.encode(values, forKey: .values)
		case .pointer(let ask, let at):
			try container.encode("pointer", forKey: .kind)
			try container.encode(ask, forKey: .ask)
			if let at {
				var point = container.nestedContainer(keyedBy: Keys.self, forKey: .at)
				try point.encode(at.x, forKey: .x)
				try point.encode(at.y, forKey: .y)
			} else {
				try container.encodeNil(forKey: .at)
			}
		}
	}

	/// The message as the page gets it.
	var json: String {
		// Encoding plain numbers and strings cannot fail.
		String(decoding: try! JSONEncoder().encode(self), as: UTF8.self)
	}
}
