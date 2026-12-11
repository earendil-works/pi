// The app's side of the host bridge (ERNDL-1474, the one spec every host implements; the page's side and the wire
// format: `apps/p4/plugins/host-bridge/spec/schemas.ts`):
//
// - The page says `hello` as its bridge starts, with its light or dark preference; the app answers with its own `hello`
//   (`hello()`): its values, numbered, and the capabilities it speaks (`pointer`, `signIn`). It sends one after each
//   commit too. The page answers each with `ready` once those values (or newer) are on screen, a page with no sign-in
//   with `signedOut` first, numbered as the `hello` it answers (`signed-out.ts`); when to uncover is the window's
//   state's (WindowState.swift). A change of the values is `values` (`update(_:)`), not answered. The page renders
//   under the cover until the app's `hello` comes: nothing goes into the page before its scripts run.
// - Every message the app sends with values takes the next number (`sequence`): it grows, and never starts again for
//   this bridge's web view, also not at a sign-in, so a number of the document before never counts for the next.
// - The pointer in the titlebar area goes to the page as `pointer` (`pointer(_:)`), numbered (`ask`, growing with
//   each, never starting again), the latest one once the one before was delivered; the page answers with the control
//   under it and the values' number it has.
// - The app's messages go out one after the other, in the order sent (each is a script run in the page): a pointer
//   given again after a `hello` reaches the page after it, and the page takes no pointer before its first `hello`
//   (ERNDL-1474, section 4, the host's rule 4). The script dispatches `pi-host` on `window` only in a top-level
//   document on the Pi's origin: it runs in whatever document the web view holds then. How each ended goes to the
//   window (`onScript`, ERNDL-1185, D1): the latest `hello` that ran, and a failed script sent since the latest `hello`
//   (an earlier one's is carried by that `hello`, which gives the page everything again).
// - Shown anyway (`speaks` false), the app says nothing until the page's next `hello` or a commit (ERNDL-1474,
//   section 5); signed out, until the window signs in again.
// - The page's messages arrive at the handler `piHost`, in the page's world, and are taken only from the main frame on
//   the Pi's own origin: frames inside the page and other sites get nothing through. Each is read as the spec says
//   (`PageMessage.read`): `version` first; in another version only a `hello` counts (the page speaks a bridge the app
//   does not), anything else is ignored quietly, as is a kind the spec does not name; a known kind that does not fit
//   is ignored and logged.

import Foundation
import OSLog
import WebKit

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
		guard let version = Wire.number(message["version"]), version == Double(HostBridge.version) else {
			// `Number.isSafeInteger` of the page side's reader.
			if kind == "hello", let version = Wire.number(message["version"]), let integer = Int(exactly: version),
				integer.magnitude <= UInt(Wire.maxSequence)
			{
				return .message(.foreignHello(version: integer))
			}
			return .ignore
		}
		guard let kind, let fields = Self.fields[kind] else { return .ignore }
		guard Set(message.keys) == fields else { return .report("\(kind): its fields are \(fields.sorted())") }
		switch kind {
		case "hello":
			guard let appearance = Wire.appearance(message["appearance"]) else {
				return .report("hello: no appearance")
			}
			return .message(.hello(appearance))
		case "ready":
			guard let sequence = Wire.sequence(message["sequence"]) else { return .report("ready: no sequence") }
			return .message(.ready(sequence: sequence))
		case "appearance":
			guard let preference = Wire.appearance(message["preference"]) else {
				return .report("appearance: no preference")
			}
			return .message(.appearance(preference))
		case "bye":
			return .message(.bye)
		case "pointer":
			return pointer(message)
		case "signedOut":
			guard let sequence = Wire.sequence(message["sequence"]) else { return .report("signedOut: no sequence") }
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
		guard let sequence = Wire.sequence(message["sequence"]), let ask = Wire.sequence(message["ask"]) else {
			return .report("pointer: no sequence or ask")
		}
		if message["control"] is NSNull { return .message(.pointer(sequence: sequence, ask: ask, control: nil)) }
		guard let control = Wire.rect(message["control"]) else { return .report("pointer: no control") }
		return .message(.pointer(sequence: sequence, ask: ask, control: control))
	}

	/// A route by its shape, as the page side's reader has it (no route-key rule: the app speaks no `route`): a key of
	/// 1 to 2,048 characters, a title of at most 256, how the history changed.
	///
	/// Characters as JSON Schema counts them, code points (pi-schema's `codePoints`; Astra, review round 29).
	private static func route(_ message: [String: Any]) -> PageReading {
		guard let key = message["key"] as? String, (1...2_048).contains(key.unicodeScalars.count),
			let title = message["title"] as? String, title.unicodeScalars.count <= 256,
			let entry = message["entry"] as? String, ["push", "replace"].contains(entry)
		else { return .report("route: no key, title or entry") }
		return .message(.route)
	}
}

/// The bridge's values on the wire, as the page side's schemas have them (`spec/schemas.ts`).
private enum Wire {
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

	/// A JSON number: they arrive as NSNumber, and a Bool is one too, but no number.
	static func number(_ value: Any?) -> Double? {
		guard let number = value as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID() else { return nil }
		return number.doubleValue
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
		try container.encode(HostBridge.version, forKey: .version)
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

/// How a script the app sent the page ended.
enum ScriptOutcome: Equatable {
	/// The app's latest `hello` ran in the page, or can no longer fail: the app fell silent with it on its way.
	case delivered
	/// The script failed: its document went away under it, its process ended, or the page broke what it uses.
	case failed
}

/// The bridge to one page: the app's values and pointer in, the page's messages out.
@MainActor
final class HostBridge {
	/// The handler's name in the page: `window.webkit.messageHandlers.piHost`.
	static let handler = "piHost"
	/// The bridge's version the app speaks: in every message it sends, and the one it takes
	/// (`VERSION` in spec/wire.ts).
	nonisolated static let version = 1

	private let receiver = Receiver()
	/// The page the messages go to, once it exists.
	weak var page: WebPage?
	/// The Pi's page: messages from any other origin are dropped, and none go to a document on another.
	///
	/// None before the app connected.
	var origin: URL? {
		didSet {
			piOrigin = origin.flatMap(Origin.init)
			connection += 1
			// A pointer waiting behind one on its way is the connection's before too (Astra, review round 31).
			nextPointer = nil
			helloOnItsWay = false
		}
	}
	/// The Pi's origin, as messages are checked against it.
	private var piOrigin: Origin?
	/// How many times the origin was set or the app fell silent: a message waiting to go out goes nowhere once the app
	/// signed in anew or stopped speaking.
	private var connection = 0
	/// The page's messages, from the main frame on the Pi's origin only.
	var onMessage: ((PageMessage) -> Void)?
	/// How each script the app sent ended (D1): the run of the latest `hello`, and the failure of one sent since it.
	///
	/// None of a sign-in before.
	var onScript: ((ScriptOutcome) -> Void)?
	/// Whether the app speaks the bridge: messages sent while it does not are dropped, and so are those still waiting
	/// to go out as it falls silent (Astra, review round 39).
	///
	/// The latest `hello` on its way then can no longer fail: it is reported `delivered` at once, its own outcome
	/// dropped (Astra, review round 43).
	var speaks = true {
		didSet {
			// Falling silent, not every assignment (the window sets it at each event).
			guard oldValue, !speaks else { return }
			connection += 1
			nextPointer = nil
			if helloOnItsWay {
				helloOnItsWay = false
				onScript?(.delivered)
			}
		}
	}
	/// Whether the outcome of the latest `hello` is still to come.
	private var helloOnItsWay = false
	/// How many `hello`s the app sent: a script's outcome counts only while no later `hello` went out.
	private var hellos = 0
	/// The values given last.
	private var current: SafeAreas?
	/// The number of the values sent last: it grows with each, never starting again.
	private(set) var sequence = 0
	/// The message sent last, while it is on its way: the next one waits for it.
	private var sending: Task<Void, Never>?
	/// The pointer still to give the page and its number (its point `nil`: it left the area), while one given before
	/// is on its way.
	private var nextPointer: (ask: Int, at: CGPoint?)?
	/// The number of the pointer given last: it grows with each, never starting again.
	private var ask = 0
	/// Whether a pointer given to the page is on its way.
	private var pointerOnItsWay = false

	/// The bridge on the content controller of `configuration`, before its page exists.
	init(configuration: inout WebPage.Configuration) {
		configuration.userContentController.add(receiver, contentWorld: .page, name: Self.handler)
		receiver.receive = { [weak self] message in self?.received(message) }
	}

	/// Whether a message from a frame (`isMainFrame`, on `origin`, none if opaque) comes from the Pi at `pi`.
	nonisolated static func accepts(isMainFrame: Bool, origin: Origin?, from pi: Origin?) -> Bool {
		isMainFrame && origin != nil && origin == pi
	}

	/// Takes the window's values: the first are kept for the next `hello`, which carries them (no document has heard of
	/// any yet); a change goes to the page with a new number (`values`).
	func update(_ areas: SafeAreas) {
		let changed = current != nil
		current = areas
		guard changed else { return }
		sequence += 1
		send(.values(sequence: sequence, values: areas))
	}

	/// Sends the page the app's `hello`: the current values with a new number, which it returns (none
	/// before any values).
	///
	/// The page's `ready` with that number or a later one answers it.
	func hello() -> Int? {
		guard let current, speaks else { return nil }
		hellos += 1
		// On its way only if it goes out at all (Opus, review round 44).
		helloOnItsWay = page != nil && piOrigin != nil
		sequence += 1
		send(.hello(sequence: sequence, values: current))
		return sequence
	}

	/// Gives the page the pointer's point in the titlebar area, or `nil` once it left it, with a new number, which it
	/// returns: the page's answer with that number is the one for this pointer.
	///
	/// The latest only goes out, once the one before was delivered (a pointer moves faster than the page needs to
	/// hear of it).
	func pointer(_ at: CGPoint?) -> Int {
		ask += 1
		// None kept while silent: it would go out behind one on its way once the app speaks again.
		guard speaks else { return ask }
		nextPointer = (ask, at)
		if !pointerOnItsWay { sendPointer() }
		return ask
	}

	private func sendPointer() {
		guard let next = nextPointer else { return }
		nextPointer = nil
		pointerOnItsWay = true
		send(.pointer(ask: next.ask, at: next.at)) { [weak self] in
			self?.pointerOnItsWay = false
			self?.sendPointer()
		}
	}

	/// Sends `message` to the page once the message before it was run, then calls `done`.
	///
	/// Nothing goes out before the app connected.
	private func send(_ message: HostMessage, done: (() -> Void)? = nil) {
		guard let page, let piOrigin, speaks else {
			done?()
			return
		}
		let arguments: [String: Any] = ["origin": piOrigin.serialized, "json": message.json]
		let before = sending
		let connection = connection
		// The page held weakly, and only once the message before was run: a message waiting keeps no closed page
		// alive (Astra, review round 29), and one of a sign-in given up meanwhile goes nowhere (Astra, review round
		// 30).
		let hello = if case .hello = message { true } else { false }
		let hellos = hellos
		sending = Task { [weak self, weak page] in
			await before?.value
			// A document that went away meanwhile (a navigation) says `hello` once its bridge starts, and the app
			// answers it then.
			// Shown anyway meanwhile: what waited goes nowhere either (Astra, review round 38).
			if self?.connection == connection, let page {
				let outcome: ScriptOutcome?
				do {
					_ = try await page.callJavaScript(Self.script, arguments: arguments, contentWorld: .page)
					outcome = hello ? .delivered : nil
				} catch {
					outcome = .failed
				}
				if let outcome, let self, self.connection == connection, self.hellos == hellos {
					if hello { self.helloOnItsWay = false }
					self.onScript?(outcome)
				}
			}
			done?()
		}
	}

	/// What the app runs in the page for a message: `pi-host` with it, in a document on the Pi's origin
	/// only (`origin`: `Origin.serialized`).
	///
	/// It runs in the main frame. The guard uses nothing the page can replace (`location` is unforgeable; a page's own
	/// `URL` is not: Astra, review round 29).
	static let script = """
		if (location.origin !== origin) return;
		window.dispatchEvent(new CustomEvent("pi-host", { detail: JSON.parse(json) }));
		"""

	private func received(_ message: WKScriptMessage) {
		let frame = message.frameInfo
		guard Self.accepts(isMainFrame: frame.isMainFrame, origin: Origin(frame.securityOrigin), from: piOrigin) else {
			return
		}
		switch PageMessage.read(message.body) {
		case .message(let parsed):
			onMessage?(parsed)
		case .ignore:
			break
		case .report(let why):
			Logger.bridge.error("bridge: a malformed message from the page: \(why, privacy: .public)")
		}
	}

	/// Holds the callback for WebKit, which keeps its message handlers.
	private final class Receiver: NSObject, WKScriptMessageHandler {
		var receive: ((WKScriptMessage) -> Void)?

		func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
			receive?(message)
		}
	}
}
