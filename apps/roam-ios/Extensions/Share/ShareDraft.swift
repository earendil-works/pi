import Foundation
import ImageIO
import Observation
import Sharing
import UIKit
import UniformTypeIdentifiers

/// What the person shares.
///
/// The system ends a share extension at about 120 MB of memory, so a picture is scaled while it is read and never
/// decoded whole.
@Observable
final class ShareDraft {
	struct Item: Identifiable {
		let id = UUID()
		let file: PendingShare.File
		let data: Data
		let preview: UIImage?
	}

	let pis = SharedPis.load()
	var pi: SharedPi?
	var note = ""
	private(set) var text: String?
	private(set) var files: [Item] = []
	private(set) var isLoading = true
	private(set) var isHandingOver = false
	private(set) var isWaiting = false
	private(set) var failure: String?
	private(set) var problem: String?

	init() { pi = pis.first }

	var isReady: Bool {
		!isLoading && !isHandingOver && failure == nil && pi != nil && (composed != nil || !files.isEmpty)
	}

	var composed: String? {
		let parts = [note.trimmingCharacters(in: .whitespacesAndNewlines), text ?? ""].filter { !$0.isEmpty }
		return parts.isEmpty ? nil : parts.joined(separator: "\n\n")
	}

	func load(_ items: [NSExtensionItem]) async {
		var texts: [String] = []
		for item in items {
			for provider in item.attachments ?? [] {
				if provider.hasItemConformingToTypeIdentifier(UTType.image.identifier) {
					await take(provider, as: .image)
				} else if provider.hasItemConformingToTypeIdentifier(UTType.fileURL.identifier) {
					await take(provider, as: .data)
				} else if provider.canLoadObject(ofClass: URL.self) {
					if let url = await Self.object(URL.self, from: provider) {
						texts.append(url.absoluteString)
					} else {
						failure = "The link could not be read."
					}
				} else if provider.canLoadObject(ofClass: String.self) {
					if let text = await Self.text(from: provider) {
						texts.append(text)
					} else {
						failure = "The text could not be read."
					}
				} else {
					await take(provider, as: .data)
				}
				guard failure == nil else {
					isLoading = false
					return
				}
			}
			// iOS gives a page's title beside its link, not as an attachment.
			if let title = item.attributedContentText?.string, !title.isEmpty, !texts.contains(title), files.isEmpty {
				texts.insert(title, at: 0)
			}
		}
		text = texts.isEmpty ? nil : texts.joined(separator: "\n")
		if text == nil, files.isEmpty { failure = "There is nothing here a session could take." }
		isLoading = false
	}

	func handOver(opening openApp: (UUID) async -> Bool) async -> Bool {
		guard isReady, let pi else { return false }
		isHandingOver = true
		defer { isHandingOver = false }
		let id: UUID
		do {
			id = try await ShareInbox.add(pi: pi, text: composed, files: files.map { ($0.file, $0.data) })
		} catch {
			problem = "This could not be saved: \(error.localizedDescription)"
			return false
		}
		if await openApp(id) { return true }
		isWaiting = true
		return false
	}

	/// The text of `provider`.
	///
	/// A share sheet hands over the string of an app as a keyed archive. `loadItem` opens it, `loadObject` fails on it
	/// (iOS 27.3).
	private static func text(from provider: NSItemProvider) async -> String? {
		let item: String? = await withCheckedContinuation { done in
			provider.loadItem(forTypeIdentifier: UTType.plainText.identifier) { item, _ in
				switch item {
				case let text as String: done.resume(returning: text)
				case let data as Data: done.resume(returning: String(data: data, encoding: .utf8))
				default: done.resume(returning: nil)
				}
			}
		}
		if let item { return item }
		return await object(String.self, from: provider)
	}

	private static func object<Value: _ObjectiveCBridgeable & Sendable>(
		_ type: Value.Type, from provider: NSItemProvider
	) async -> Value? where Value._ObjectiveCType: NSItemProviderReading {
		await withCheckedContinuation { done in
			_ = provider.loadObject(ofClass: type) { value, _ in done.resume(returning: value) }
		}
	}

	private func take(_ provider: NSItemProvider, as type: UTType) async {
		guard files.count < ShareInbox.maxFiles else {
			failure = "A session takes at most \(ShareInbox.maxFiles) files at once."
			return
		}
		let room = ShareInbox.maxBytes - files.reduce(0) { $0 + $1.data.count }
		switch await Self.read(provider, as: type, room: room) {
		case .item(let item): files.append(item)
		case .tooLarge: failure = "\(provider.suggestedName ?? "A file") is too much: a session takes 8 MB at once."
		case .unreadable: failure = "\(provider.suggestedName ?? "A file") could not be read."
		}
	}

	private enum Reading {
		case item(Item)
		case tooLarge
		case unreadable
	}

	private nonisolated static func read(_ provider: NSItemProvider, as type: UTType, room: Int) async -> Reading {
		await withCheckedContinuation { done in
			_ = provider.loadFileRepresentation(forTypeIdentifier: type.identifier) { url, _ in
				guard let url else { return done.resume(returning: .unreadable) }
				done.resume(returning: item(at: url, isImage: type == .image, room: room))
			}
		}
	}

	private nonisolated static func item(at url: URL, isImage: Bool, room: Int) -> Reading {
		let kind = UTType(filenameExtension: url.pathExtension) ?? .data
		guard let size = try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize else { return .unreadable }
		let small = kind.conforms(to: .image) || isImage ? scaled(url, to: 320) : nil
		// Not every browser shows formats such as HEIC, so those become JPEG, as do large pictures.
		if isImage, size > 1_500_000 || !(kind == .jpeg || kind == .png || kind == .gif),
			let data = scaled(url, to: 2048)?.jpegData(compressionQuality: 0.85), data.count <= room
		{
			let name = url.deletingPathExtension().lastPathComponent + ".jpg"
			return .item(Item(file: .init(name: name, type: "image/jpeg"), data: data, preview: small))
		}
		guard size <= room else { return .tooLarge }
		guard let data = try? Data(contentsOf: url) else { return .unreadable }
		let type = kind.preferredMIMEType ?? "application/octet-stream"
		return .item(Item(file: .init(name: url.lastPathComponent, type: type), data: data, preview: small))
	}

	private nonisolated static func scaled(_ url: URL, to side: Int) -> UIImage? {
		guard let source = CGImageSourceCreateWithURL(url as CFURL, nil) else { return nil }
		let options: [CFString: Any] = [
			kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true,
			kCGImageSourceThumbnailMaxPixelSize: side,
		]
		return CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary).map { UIImage(cgImage: $0) }
	}
}
