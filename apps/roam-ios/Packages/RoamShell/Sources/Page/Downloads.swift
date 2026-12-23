import Foundation
import OSLog
import Observation
import PiCore
import WebKit

/// One sign-in's downloads, newest first.
@MainActor
@Observable
public final class Downloads {
	private(set) var items: [Download] = []
	private(set) var earlier: [URL] = []
	@ObservationIgnored private let folder: URL

	/// Downloads into this sign-in's `folder`.
	public init(folder: URL) {
		self.folder = folder
		let files = try? FileManager.default.contentsOfDirectory(
			at: folder, includingPropertiesForKeys: [.contentModificationDateKey], options: .skipsHiddenFiles)
		let changed = { (url: URL) in
			(try? url.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate) ?? .distantPast
		}
		earlier = (files ?? []).sorted { changed($0) > changed($1) }
	}

	/// Whether there is anything to list.
	public var isEmpty: Bool { items.isEmpty && earlier.isEmpty }

	/// Whether a download runs.
	public var isRunning: Bool { items.contains(where: \.isRunning) }

	func take(_ download: WKDownload, finished: @escaping @MainActor (URL) -> Void) {
		items.insert(Download(download, list: self, finished: finished), at: 0)
	}

	func remove(_ file: URL) {
		try? FileManager.default.removeItem(at: file)
		earlier.removeAll { $0 == file }
		items.removeAll { $0.file == file && !$0.isRunning }
	}

	func remove(_ download: Download) {
		items.removeAll { $0 === download && !$0.isRunning }
	}

	fileprivate func destination(for suggested: String) -> URL? {
		do {
			try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
		} catch {
			Logger.window.error("no Downloads folder: \(error.code, privacy: .public) \(error, privacy: .private)")
			return nil
		}
		let running = Set(items.compactMap { $0.isRunning ? $0.file?.lastPathComponent : nil })
		return Self.destination(for: suggested, in: folder) { [folder] name in
			running.contains(name) || FileManager.default.fileExists(atPath: folder.appending(path: name).path)
		}
	}

	nonisolated static func destination(for suggested: String, in folder: URL, taken: (String) -> Bool) -> URL {
		// The server chooses the name. It must be one visible file in the folder, never a path or a parent folder.
		let suggested =
			suggested.isEmpty || suggested.hasPrefix(".") || suggested.contains("/") ? "Download" : suggested
		var (base, ext) = (suggested, "")
		if let dot = suggested.lastIndex(of: "."), dot != suggested.startIndex {
			(base, ext) = (String(suggested[..<dot]), String(suggested[dot...]))
		}
		var name = suggested
		var number = 2
		while taken(name) {
			name = "\(base) \(number)\(ext)"
			number += 1
		}
		return folder.appending(path: name, directoryHint: .notDirectory)
	}
}

/// One download of the app's list: the delegate of WebKit's `WKDownload`.
@MainActor
@Observable
final class Download: NSObject, Identifiable, WKDownloadDelegate {
	/// Where a download is.
	enum State: Equatable {
		/// It runs: `received` bytes of `expected` (none while the server said no length).
		case running(received: Int64, expected: Int64?)
		/// It ended, `size` bytes in its file.
		case finished(size: Int64)
		/// It failed; nothing of it is left.
		case failed
		/// The person stopped it; nothing of it is left.
		case stopped
	}

	private(set) var file: URL?
	private(set) var state = State.running(received: 0, expected: nil)
	@ObservationIgnored private let download: WKDownload
	@ObservationIgnored private weak var list: Downloads?
	@ObservationIgnored private var progress: NSKeyValueObservation?
	@ObservationIgnored private let finished: @MainActor (URL) -> Void

	init(_ download: WKDownload, list: Downloads, finished: @escaping @MainActor (URL) -> Void) {
		self.download = download
		self.finished = finished
		self.list = list
		super.init()
		download.delegate = self
	}

	/// Its file's name, none before WebKit asked where it goes.
	var name: String { file?.lastPathComponent ?? "" }

	var isRunning: Bool { if case .running = state { true } else { false } }

	func stop() {
		guard isRunning else { return }
		ended(.stopped)
		download.cancel { [file] _ in
			if let file { try? FileManager.default.removeItem(at: file) }
		}
	}

	func download(
		_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String,
		completionHandler: @escaping @MainActor (URL?) -> Void
	) {
		guard isRunning, let destination = list?.destination(for: suggestedFilename) else {
			ended(.failed)
			return completionHandler(nil)
		}
		file = destination
		progress = download.progress.observe(\.completedUnitCount) { [weak self] progress, _ in
			let received = progress.completedUnitCount
			let expected = progress.totalUnitCount > 0 ? progress.totalUnitCount : nil
			Task { @MainActor in
				guard let self, self.isRunning else { return }
				self.state = .running(received: received, expected: expected)
			}
		}
		completionHandler(destination)
	}

	func downloadDidFinish(_ download: WKDownload) {
		guard isRunning else { return }
		let size = try? file?.resourceValues(forKeys: [.fileSizeKey]).fileSize
		ended(.finished(size: size.map(Int64.init) ?? download.progress.completedUnitCount))
		if let file { finished(file) }
	}

	func download(_ download: WKDownload, didFailWithError error: any Error, resumeData: Data?) {
		guard isRunning else { return }
		// The error itself may hold the file's address, which signs in.
		Logger.window.error("a download failed: \(error.code, privacy: .public)")
		ended(.failed)
	}

	private func ended(_ state: State) {
		self.state = state
		progress?.invalidate()
		progress = nil
		if state == .failed, let file { try? FileManager.default.removeItem(at: file) }
	}
}
