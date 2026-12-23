import Foundation
import OSLog

/// A share that waits for its Pi's page.
public struct PendingShare: Identifiable, Sendable {
	/// A file of a share, as the bridge's `compose` names it.
	public struct File: Codable, Hashable, Sendable {
		/// Its name.
		public let name: String
		/// Its MIME type.
		public let type: String

		/// A file called `name` with the MIME type `type`.
		public init(name: String, type: String) {
			self.name = name
			self.type = type
		}
	}

	/// A file of a share that cannot be read.
	public struct Unreadable: Error {
		/// The file's name.
		public let name: String
	}

	struct Manifest: Codable, Sendable {
		var id: UUID
		var pi: String
		var inbox: String?
		var text: String?
		var files: [File]
		var sharedAt: Date
	}

	let manifest: Manifest
	let folder: URL

	/// The share's id.
	public var id: UUID { manifest.id }
	/// The Pi and the sign-in that the share is for.
	public var address: ShareAddress { ShareAddress(pi: manifest.pi, signIn: manifest.inbox) }
	/// The text for the composer.
	public var text: String? { manifest.text }
	/// The files for the composer.
	public var files: [File] { manifest.files }

	/// The contents of `files` in base64, as the bridge takes them, in the same order.
	///
	/// - Throws: `Unreadable` for the first file that cannot be read. A share goes whole or not at all.
	@concurrent public func contents() async throws(Unreadable) -> [String] {
		var contents: [String] = []
		for (index, file) in files.enumerated() {
			guard let data = try? Data(contentsOf: content(index)) else { throw Unreadable(name: file.name) }
			contents.append(data.base64EncodedString())
		}
		return contents
	}

	/// Copies the files under their own names, for the person to share or save.
	///
	/// A file that cannot be read has no copy. The copies stay until `removeCopies()`.
	@concurrent public func copies() async -> [URL] {
		files.enumerated().compactMap { index, file in
			let folder = copiesFolder.appending(path: "\(index)")
			let copy = folder.appending(path: file.name, directoryHint: .notDirectory)
			let manager = FileManager.default
			if manager.fileExists(atPath: copy.path) { return copy }
			do {
				try manager.createDirectory(at: folder, withIntermediateDirectories: true)
				try manager.copyItem(at: content(index), to: copy)
				return copy
			} catch {
				return nil
			}
		}
	}

	/// Removes the copies that `copies()` made.
	public func removeCopies() { try? FileManager.default.removeItem(at: copiesFolder) }

	/// Tells the share extension that the app has the share (`ShareInbox.isTaken`).
	public func take() { try? Data().write(to: folder.appending(path: Self.taken)) }

	/// Deletes the share and its files.
	public func remove() {
		do {
			try FileManager.default.removeItem(at: folder)
		} catch {
			Logger.sharing.error("a share was not removed: \(error, privacy: .private)")
		}
	}

	fileprivate static let taken = "taken"

	private func content(_ index: Int) -> URL { folder.appending(path: "\(index)") }

	private var copiesFolder: URL { FileManager.default.temporaryDirectory.appending(path: "shares/\(id)") }
}

/// The shares that wait in the app group.
///
/// Each one is a folder, `shares/<id>/`, which is moved into place when it is complete. So the app never reads a
/// partial share.
public enum ShareInbox {
	/// The most bytes in the files of one share, which is the bridge's limit.
	public static let maxBytes = 8 * 1024 * 1024
	/// The most files in one share, which is the bridge's limit.
	public static let maxFiles = 20

	private static var root: URL { AppGroup.folder.appending(path: "shares") }

	private struct TextTooLong: LocalizedError {
		var errorDescription: String? { "The message and shared text together exceed 100,000 characters." }
	}

	/// Saves a share whole or not at all, and returns its id.
	@discardableResult @concurrent public static func add(
		pi: SharedPi, text: String?, files: [(file: PendingShare.File, data: Data)]
	) async throws -> UUID {
		// The page counts Unicode code points, not Swift's `Character` values.
		if let text, text.unicodeScalars.count > 100_000 { throw TextTooLong() }
		let manager = FileManager.default
		let id = UUID()
		let partial = root.appending(path: ".\(id)")
		do {
			try manager.createDirectory(at: partial, withIntermediateDirectories: true)
			for (index, file) in files.enumerated() { try file.data.write(to: partial.appending(path: "\(index)")) }
			let manifest = PendingShare.Manifest(
				id: id, pi: pi.id, inbox: pi.inbox, text: text, files: files.map(\.file), sharedAt: .now)
			try JSONEncoder().encode(manifest).write(to: partial.appending(path: "share.json"))
			try manager.moveItem(at: partial, to: root.appending(path: "\(id)"))
			return id
		} catch {
			try? manager.removeItem(at: partial)
			throw error
		}
	}

	/// The link that opens the app for the share `id`, `<scheme>://share/<id>`.
	public static func link(to id: UUID, scheme: String) -> URL? { URL(string: "\(scheme)://share/\(id.uuidString)") }

	/// The share that `url` names, if `url` is exactly such a link.
	///
	/// Any app can open one, so it only decides which waiting share comes first.
	public static func share(in url: URL, scheme: String) -> UUID? {
		guard let id = UUID(uuidString: url.lastPathComponent), url == link(to: id, scheme: scheme) else { return nil }
		return id
	}

	/// Whether the app took the share `id`.
	///
	/// The app marks the share's folder and later deletes it, so a missing folder counts too.
	public static func isTaken(_ id: UUID) -> Bool {
		let folder = root.appending(path: "\(id)")
		let manager = FileManager.default
		return manager.fileExists(atPath: folder.appending(path: PendingShare.taken).path)
			|| !manager.fileExists(atPath: folder.path)
	}

	/// The shares that wait, the oldest first.
	public static func pending() -> [PendingShare] {
		let folders = try? FileManager.default.contentsOfDirectory(
			at: root, includingPropertiesForKeys: nil, options: .skipsHiddenFiles)
		return (folders ?? []).compactMap { folder in
			guard let data = try? Data(contentsOf: folder.appending(path: "share.json")),
				let manifest = try? JSONDecoder().decode(PendingShare.Manifest.self, from: data)
			else {
				Logger.sharing.error("a share does not read: \(folder.lastPathComponent, privacy: .private)")
				return nil
			}
			return PendingShare(manifest: manifest, folder: folder)
		}
		.sorted { $0.manifest.sharedAt < $1.manifest.sharedAt }
	}
}
