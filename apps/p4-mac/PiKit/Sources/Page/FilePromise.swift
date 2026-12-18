// One file a drag carries out of the page (FileDrag.swift), promised to where the drag is dropped (macOS's
// `NSFilePromiseProvider`): its name and type at once; its bytes once the destination asks for them, from the address
// the page gives then (`address`), downloaded with nothing of the app's (the address signs in), shown in Finder as the
// file's progress, written where the destination says with the person's default permissions (the file is made empty
// first, then replaced by the download, which keeps what it was made with), and removed again when the download
// fails. The first file of a drag also carries the page's own data (its text, its types), so a drop that takes words or
// the page's types finds them, and a drag of one file is one item.

import AppKit
import OSLog
import UniformTypeIdentifiers

/// A file a drag carries out of the page (see the file's head).
final class FilePromise: NSObject, NSFilePromiseProviderDelegate, @unchecked Sendable {
	// Immutable after `init`: the delegate's calls come on its own queue.
	private let file: DraggedFile
	private let address: @MainActor @Sendable () async -> URL?
	private let queue: OperationQueue = {
		let queue = OperationQueue()
		queue.qualityOfService = .userInitiated
		return queue
	}()

	/// The promise of `file`, its address asked with `address` when the destination asks for it.
	init(file: DraggedFile, address: @escaping @MainActor @Sendable () async -> URL?) {
		self.file = file
		self.address = address
	}

	/// The promise's provider for a drag, carrying `data` (the page's own types) too.
	@MainActor func provider(carrying data: [(NSPasteboard.PasteboardType, Data)]) -> NSFilePromiseProvider {
		let type = UTType(filenameExtension: (file.name as NSString).pathExtension) ?? .data
		let provider = Provider(fileType: type.identifier, delegate: self)
		provider.data = data
		return provider
	}

	func filePromiseProvider(_ provider: NSFilePromiseProvider, fileNameForType fileType: String) -> String {
		file.name
	}

	func operationQueue(for provider: NSFilePromiseProvider) -> OperationQueue { queue }

	func filePromiseProvider(
		_ provider: NSFilePromiseProvider, writePromiseTo url: URL, completionHandler: @escaping (Error?) -> Void
	) {
		let done = Done(completionHandler)
		let address = address
		Task { @MainActor in
			guard let source = await address() else {
				Logger.window.error("drag: no address for a file the page dragged")
				done.call(CocoaError(.fileReadUnknown))
				return
			}
			Self.download(source, to: url, done: done)
		}
	}

	/// Downloads `source` into `destination`, its progress published for Finder, then calls `done`.
	private static func download(_ source: URL, to destination: URL, done: Done) {
		// Made empty first: the download replaces it, keeping the permissions a file the person makes gets.
		guard FileManager.default.createFile(atPath: destination.path, contents: nil) else {
			done.call(CocoaError(.fileWriteUnknown))
			return
		}
		let progress = Progress(totalUnitCount: 1)
		progress.kind = .file
		progress.fileURL = destination
		progress.fileOperationKind = .downloading
		progress.publish()
		let task = URLSession.shared.downloadTask(with: source) { temporary, response, error in
			defer { progress.unpublish() }
			do {
				if let error { throw error }
				guard let temporary, (response as? HTTPURLResponse)?.statusCode == 200 else {
					throw CocoaError(.fileReadUnknown)
				}
				_ = try FileManager.default.replaceItemAt(destination, withItemAt: temporary)
				done.call(nil)
			} catch {
				Logger.window.error("drag: a file's download failed: \(error, privacy: .public)")
				try? FileManager.default.removeItem(at: destination)
				done.call(error)
			}
		}
		progress.addChild(task.progress, withPendingUnitCount: 1)
		task.resume()
	}

	/// The destination's completion handler, called once from whichever queue the download ends on.
	private final class Done: @unchecked Sendable {
		private let handler: (Error?) -> Void

		init(_ handler: @escaping (Error?) -> Void) { self.handler = handler }

		func call(_ error: Error?) { handler(error) }
	}

	/// A promise's provider that writes the page's own data (`data`) too.
	private final class Provider: NSFilePromiseProvider {
		var data: [(NSPasteboard.PasteboardType, Data)] = []

		override func writableTypes(for pasteboard: NSPasteboard) -> [NSPasteboard.PasteboardType] {
			super.writableTypes(for: pasteboard) + data.map(\.0)
		}

		override func writingOptions(forType type: NSPasteboard.PasteboardType, pasteboard: NSPasteboard)
			-> NSPasteboard.WritingOptions
		{
			data.contains { $0.0 == type } ? [] : super.writingOptions(forType: type, pasteboard: pasteboard)
		}

		override func pasteboardPropertyList(forType type: NSPasteboard.PasteboardType) -> Any? {
			data.first { $0.0 == type }?.1 ?? super.pasteboardPropertyList(forType: type)
		}
	}
}
