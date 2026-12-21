// Watches one file in a folder through FSEvents: pi-env's agent.json for the agent's upkeep.

import CoreServices
import Darwin
import Foundation

final class FileWatch {
	private let stream: FSEventStreamRef

	/// The folder need not exist yet: FSEvents follows a path (measured).
	init?(
		_ name: String, in folder: URL, latency: Duration = .milliseconds(300), queue: DispatchQueue,
		changed: @escaping @Sendable () -> Void
	) {
		let folder = Self.realPath(of: folder)
		let target = Target(folder: folder, file: "\(folder)/\(name)", changed: changed)
		var context = FSEventStreamContext(
			version: 0, info: Unmanaged.passUnretained(target).toOpaque(),
			retain: { info in
				guard let info else { return nil }
				_ = Unmanaged<Target>.fromOpaque(info).retain()
				return UnsafeRawPointer(info)
			},
			release: { info in
				guard let info else { return }
				Unmanaged<Target>.fromOpaque(info).release()
			},
			copyDescription: nil)
		let flags =
			kFSEventStreamCreateFlagUseCFTypes | kFSEventStreamCreateFlagFileEvents | kFSEventStreamCreateFlagWatchRoot
		guard
			let stream = FSEventStreamCreate(
				nil,
				{ _, info, count, paths, flags, _ in
					guard let info else { return }
					let flags = Array(UnsafeBufferPointer(start: flags, count: count))
					Unmanaged<Target>.fromOpaque(info).takeUnretainedValue().heard(paths, flags)
				},
				&context, [folder] as CFArray,
				FSEventStreamEventId(kFSEventStreamEventIdSinceNow), latency.seconds, FSEventStreamCreateFlags(flags))
		else { return nil }
		self.stream = stream
		FSEventStreamSetDispatchQueue(stream, queue)
		guard FSEventStreamStart(stream) else {
			FSEventStreamInvalidate(stream)
			FSEventStreamRelease(stream)
			return nil
		}
	}

	deinit {
		FSEventStreamStop(stream)
		FSEventStreamInvalidate(stream)
		FSEventStreamRelease(stream)
	}

	// FSEvents reports real paths, so one through a link (`/tmp`) hears nothing (measured). Only the part that exists
	// can be resolved; the rest is kept as given.
	private static func realPath(of folder: URL) -> String {
		var path = folder.standardizedFileURL.path(percentEncoded: false)
		var rest: [String] = []
		while path.count > 1 {
			if path.hasSuffix("/") {
				path.removeLast()
				continue
			}
			if let resolved = realpath(path, nil) {
				defer { free(resolved) }
				return ([String(cString: resolved)] + rest.reversed()).joined(separator: "/")
			}
			let last = (path as NSString).lastPathComponent
			rest.append(last)
			path = (path as NSString).deletingLastPathComponent
		}
		return "/" + rest.reversed().joined(separator: "/")
	}

	private final class Target {
		let folder: String
		let file: String
		let changed: @Sendable () -> Void

		init(folder: String, file: String, changed: @escaping @Sendable () -> Void) {
			self.folder = folder
			self.file = file
			self.changed = changed
		}

		// A folder removed whole (pi-env's uninstall) is one event for the folder and none for its files (measured);
		// dropped events and a moved or removed root say only "rescan". Telling once too often costs one read.
		func heard(_ paths: UnsafeMutableRawPointer, _ flags: [FSEventStreamEventFlags]) {
			let paths = Unmanaged<CFArray>.fromOpaque(paths).takeUnretainedValue() as? [String] ?? []
			let told = zip(paths, flags).contains { path, flags in
				path == file || path == folder || flags & Self.rescan != 0
			}
			if told { changed() }
		}

		private static let rescan = FSEventStreamEventFlags(
			kFSEventStreamEventFlagMustScanSubDirs | kFSEventStreamEventFlagUserDropped
				| kFSEventStreamEventFlagKernelDropped | kFSEventStreamEventFlagRootChanged)
	}
}

extension Duration {
	fileprivate var seconds: CFTimeInterval {
		let (seconds, attoseconds) = components
		return CFTimeInterval(seconds) + CFTimeInterval(attoseconds) / 1e18
	}
}
