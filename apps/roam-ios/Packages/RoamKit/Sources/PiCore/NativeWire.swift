import Foundation

/// A key of the row above the keyboard.
public struct PageKey: Equatable, Identifiable, Sendable {
	/// The id that the app sends back.
	public let id: String
	/// The word for VoiceOver, and for a symbol that iOS does not know.
	public let label: String
	/// The SF Symbol, if any.
	public let symbol: String?
	/// Whether the key is held down, as a sticky Control is.
	public let pressed: Bool
	/// Whether the app sends the key again while a finger holds it.
	public let repeats: Bool
}

/// What the page tells the app beside the messages of `PageMessage`.
///
/// The rules are in `apps/roam/plugins/host-bridge/spec`. `HostBridge` asks this reader first, and the Mac's reader for
/// every other kind.
public enum NativePageMessage {
	case haptic(style: String)
	/// Open the share sheet with a text, a link, or both.
	case share(PageShare)
	/// Show this row of keys for the focused field, or no row for `nil`.
	case keys([PageKey]?)
	/// The `compose` with this id is in a composer.
	case composed(id: String)

	/// How the app takes a message.
	public enum Reading {
		case message(NativePageMessage)
		/// Another kind, or another version of the bridge.
		case other
		/// One of these kinds that breaks the rules, and why.
		case report(String)
	}

	/// Reads `body`, which the page posted and which can be anything.
	public static func read(_ body: Any) -> Reading {
		guard let message = body as? [String: Any], let kind = message["kind"] as? String,
			HostBridgeWire.number(message["version"]) == Double(HostBridgeWire.version)
		else { return .other }
		let fields = Fields(message, "kind", "version")
		switch kind {
		case "haptic":
			guard fields.only("style"), let style = message["style"] as? String, styles.contains(style) else {
				return .report("haptic: no style")
			}
			return .message(.haptic(style: style))
		case "share":
			guard fields.only("title", "text", "url"), let share = PageShare(message) else {
				return .report("share: no text or link, or one that does not fit")
			}
			return .message(.share(share))
		case "keys":
			if fields.only("items"), message["items"] is NSNull { return .message(.keys(nil)) }
			guard fields.only("items"), let items = message["items"] as? [Any], (1...16).contains(items.count) else {
				return .report("keys: no items")
			}
			let keys = items.compactMap(PageKey.init(_:))
			guard keys.count == items.count, Set(keys.map(\.id)).count == keys.count else {
				return .report("keys: a key that does not fit, or an id twice")
			}
			return .message(.keys(keys))
		case "composed":
			guard fields.only("id"), let id = Fields.text(message["id"], 1...64)?.value else {
				return .report("composed: no id")
			}
			return .message(.composed(id: id))
		default:
			return .other
		}
	}

	private static let styles: Set<String> = [
		"selection", "light", "medium", "heavy", "success", "warning", "error",
	]
}

/// What the page gives the share sheet.
public struct PageShare: Equatable {
	/// The sheet's title.
	public var title: String?
	/// The text to share.
	public var text: String?
	/// The address to share.
	public var url: URL?

	fileprivate init?(_ message: [String: Any]) {
		guard let title = Fields.text(message["title"], 1...256), let text = Fields.text(message["text"], 1...100_000),
			let address = Fields.text(message["url"], 1...8_192)
		else { return nil }
		self.title = title.value
		self.text = text.value
		if let address = address.value {
			guard let url = URL(string: address), ["http", "https"].contains(url.scheme?.lowercased() ?? ""),
				url.host() != nil
			else { return nil }
			self.url = url
		}
		if self.text == nil, url == nil { return nil }
	}
}

extension PageKey {
	fileprivate init?(_ value: Any) {
		guard let item = value as? [String: Any], Fields(item).only("id", "label", "symbol", "pressed", "repeats"),
			let id = Fields.text(item["id"], 1...64)?.value, let label = Fields.text(item["label"], 1...32)?.value,
			let symbol = Fields.text(item["symbol"], 1...64), let pressed = Fields.flag(item["pressed"]),
			let repeats = Fields.flag(item["repeats"])
		else { return nil }
		self.init(id: id, label: label, symbol: symbol.value, pressed: pressed, repeats: repeats)
	}
}

/// Whether the bridge may name the route `key`, by the rules of the spec's `isRouteKey`.
///
/// Such a route is an absolute path with an optional query. It has no leading `//`, backslash, control character,
/// fragment, or dot segment.
public func isRouteKey(_ key: String) -> Bool {
	guard key.unicodeScalars.count <= 2_048, key.hasPrefix("/"), !key.hasPrefix("//"),
		!key.unicodeScalars.contains(where: { $0 == "\\" || $0 == "#" || $0.value < 0x20 || $0.value == 0x7F })
	else { return false }
	let path = key.prefix { $0 != "?" }
	return path.split(separator: "/", omittingEmptySubsequences: false).allSatisfy { segment in
		guard let decoded = segment.removingPercentEncoding else { return false }
		return decoded != "." && decoded != ".." && !decoded.contains("\\")
	}
}

private struct Fields {
	private let names: Set<String>

	init(_ object: [String: Any], _ common: String...) {
		names = Set(object.keys).subtracting(common)
	}

	func only(_ allowed: String...) -> Bool { names.isSubset(of: allowed) }

	struct Text {
		var value: String?
	}

	/// The bridge counts texts in code points.
	static func text(_ value: Any?, _ length: ClosedRange<Int>) -> Text? {
		guard let value else { return Text() }
		guard let text = value as? String, length.contains(text.unicodeScalars.count) else { return nil }
		return Text(value: text)
	}

	/// `NSNumber` holds both numbers and booleans, and the bridge takes only a boolean here.
	static func flag(_ value: Any?) -> Bool? {
		guard let value else { return false }
		guard let flag = value as? NSNumber, CFGetTypeID(flag) == CFBooleanGetTypeID() else { return nil }
		return flag.boolValue
	}
}

/// A file the app hands the page's composer.
public struct ComposeFile: Equatable, Sendable {
	/// The file's name.
	public let name: String
	/// The media type.
	public let type: String
	/// The bytes in base64.
	public let data: String

	/// A file called `name` with the media type `type` and the base64 bytes `data`.
	public init(name: String, type: String, data: String) {
		self.name = name
		self.type = type
		self.data = data
	}
}

/// What the app tells the page beside the messages of `HostMessage`.
public enum NativeHostMessage: Encodable, Equatable, Sendable {
	/// The person tapped the key `id`.
	case key(id: String)
	/// Put the text and the files into a new session's composer, once for each `id`.
	case compose(id: String, text: String?, files: [ComposeFile])
	/// Drop the `compose` with this id, unless a composer has it already.
	case discard(id: String)

	static let capabilities = ["signIn", "route", "haptic", "share", "keys", "compose"]

	private enum Keys: String, CodingKey { case kind, version, id, text, files }
	private enum FileKeys: String, CodingKey { case name, type, data }

	/// Encodes the message as the bridge's spec has it.
	public func encode(to encoder: any Encoder) throws {
		var container = encoder.container(keyedBy: Keys.self)
		try container.encode(HostBridgeWire.version, forKey: .version)
		switch self {
		case .key(let id):
			try container.encode("key", forKey: .kind)
			try container.encode(id, forKey: .id)
		case .discard(let id):
			try container.encode("discard", forKey: .kind)
			try container.encode(id, forKey: .id)
		case .compose(let id, let text, let files):
			try container.encode("compose", forKey: .kind)
			try container.encode(id, forKey: .id)
			try container.encodeIfPresent(text, forKey: .text)
			guard !files.isEmpty else { return }
			var list = container.nestedUnkeyedContainer(forKey: .files)
			for file in files {
				var item = list.nestedContainer(keyedBy: FileKeys.self)
				try item.encode(file.name, forKey: .name)
				try item.encode(file.type, forKey: .type)
				try item.encode(file.data, forKey: .data)
			}
		}
	}

	/// The message in JSON, as the page gets it.
	public var json: String {
		// Encoding strings and numbers cannot fail.
		String(decoding: try! JSONEncoder().encode(self), as: UTF8.self)
	}
}

/// A `compose` message that can be encoded on any thread, because its files take a while.
public struct ComposeMessage: Sendable {
	/// The message in JSON, as the page gets it.
	public let json: String

	/// A message with `text` and `files` for a new session's composer.
	///
	/// The page takes each `id` only once.
	public init(id: String, text: String?, files: [ComposeFile]) {
		json = NativeHostMessage.compose(id: id, text: text, files: files).json
	}
}

extension WindowState {
	/// Whether the app answered the page's visit, so that the phone's messages count.
	///
	/// This is false after the page's `bye`, after a `hello` in another version, and on a page shown anyway, until its
	/// next `hello`.
	public var isAnswered: Bool { takesAnswers(.max) }
}

extension HostMessage {
	/// The message as the page gets it from this app, whose `hello` names the phone's capabilities.
	public var phoneJSON: String {
		guard case .hello = self else { return json }
		// The shared encoder made this object, so reading it back cannot fail.
		var message = try! JSONSerialization.jsonObject(with: Data(json.utf8)) as! [String: Any]
		message["capabilities"] = NativeHostMessage.capabilities
		return String(decoding: try! JSONSerialization.data(withJSONObject: message), as: UTF8.self)
	}
}
