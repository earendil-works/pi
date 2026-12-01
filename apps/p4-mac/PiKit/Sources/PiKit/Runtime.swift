// The copy of the app's payload the Pi runs from (ERNDL-1375): Node and p3, which the app carries in
// `Contents/Resources/runtime/`, never run from the bundle (ERNDL-1197, Q7: an update swaps the bundle while the Pi
// runs). The payload is copied into `<root>/<key>/`, the key being the sha256 of its manifest (`MANIFEST`, written by
// `scripts/sign-app.sh`: one line `<sha256> <size> <path>` per file), so an unchanged payload is never copied twice and
// the lifecycle and the updater name a copy by its key. The root is the caller's (ERNDL-1197:
// `~/Library/Application Support/Pi/Runtime/`); besides the copies it holds the updater's `Current` link and this
// file's lock, and a copy touches nothing there but its own staging folders and its key's folder.
//
// The copy is a clone of the payload's folder: one `clonefile`, under 1 s for p3's 27,000 files on an M2, where cloning
// them one by one took 12 s; across volumes it falls back to copying. It is made in a staging folder, checked (every
// file the manifest lists, with its size, and nothing else), marked complete and renamed into place, under a lock, so a
// crash leaves no half copy under a key and two app instances make one copy. The check reads no file's bytes (5 s for
// the payload's 234 MB): the bundle's signature covers them, and the clone shares them. The smoke test checks hashes.
import CryptoKit
import Darwin
import Foundation

/// A copy of the payload, ready to run.
public struct RuntimeCopy: Sendable, Equatable {
	/// The sha256 of the payload's manifest, in hex: the name of the copy's folder.
	public let key: String
	/// The copy's folder.
	public let directory: URL

	/// The copy's Node.
	public var node: URL { directory.appending(path: "node/bin/node", directoryHint: .notDirectory) }

	/// The copy's p3 command, which the copy's Node runs.
	public var p3: URL {
		directory.appending(path: "p3/node_modules/@earendil-works/p3/dist/p3.js", directoryHint: .notDirectory)
	}
}

/// Why a payload was not copied.
public enum RuntimeCopyError: Error, Equatable {
	/// The payload has no manifest, or one that is not readable.
	case noManifest(URL)
	/// A line of the manifest is not `<sha256> <size> <path>` (1-based).
	case badManifest(line: Int)
	/// The copy does not hold the file the manifest lists, or holds it with another size.
	case missing(String)
	/// The copy holds a file or a link the manifest does not list.
	case unlisted(String)
}

/// The copy of `payload` in `root`, made now unless it is there: `payload` is a folder with a `MANIFEST`, `root` the
/// folder that keeps the copies (made when missing).
public func copyRuntime(from payload: URL, into root: URL) throws -> RuntimeCopy {
	let manifestURL = payload.appending(path: "MANIFEST", directoryHint: .notDirectory)
	guard let manifest = try? Data(contentsOf: manifestURL) else { throw RuntimeCopyError.noManifest(manifestURL) }
	let key = SHA256.hash(data: manifest).map { String(format: "%02x", $0) }.joined()
	try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
	let lock = try RuntimeLock(root.appending(path: ".lock", directoryHint: .notDirectory))
	defer { lock.release() }
	let copy = RuntimeCopy(key: key, directory: root.appending(path: key, directoryHint: .isDirectory))
	if FileManager.default.fileExists(atPath: completeMark(copy.directory).path(percentEncoded: false)) { return copy }
	// Under the lock nobody else copies: what is here is left over from a crash (a staging folder, or a folder
	// under the key that never got its mark, from before the rename was the last step).
	try removeStaging(in: root)
	try? FileManager.default.removeItem(at: copy.directory)
	let entries = try manifestEntries(manifest)
	let staging = root.appending(path: ".staging-\(UUID().uuidString)", directoryHint: .isDirectory)
	do {
		try clone(payload, to: staging)
		try check(staging, against: entries)
		try Data().write(to: completeMark(staging))
		try FileManager.default.moveItem(at: staging, to: copy.directory)
	} catch {
		try? FileManager.default.removeItem(at: staging)
		throw error
	}
	return copy
}

/// The mark of a complete copy: written after the check, before the rename.
private func completeMark(_ directory: URL) -> URL {
	directory.appending(path: ".complete", directoryHint: .notDirectory)
}

/// The manifest's files: size by path, relative to the payload.
private func manifestEntries(_ manifest: Data) throws -> [String: Int] {
	var entries: [String: Int] = [:]
	let lines = String(decoding: manifest, as: UTF8.self).split(separator: "\n", omittingEmptySubsequences: false)
	for (index, line) in lines.enumerated() {
		if line.isEmpty, index == lines.count - 1 { break }
		let fields = line.split(separator: " ", maxSplits: 2, omittingEmptySubsequences: false)
		guard fields.count == 3, fields[0].count == 64, let size = Int(fields[1]), size >= 0, !fields[2].isEmpty
		else { throw RuntimeCopyError.badManifest(line: index + 1) }
		entries[String(fields[2])] = size
	}
	return entries
}

/// Clones `source`'s folder to `destination` in one call; across volumes, where APFS cannot clone, copies it.
private func clone(_ source: URL, to destination: URL) throws {
	// Without the trailing slash of a folder's URL: `clonefile` reads one on its destination as a folder that exists.
	let (from, to) = (source.standardizedFileURL.path, destination.standardizedFileURL.path)
	if Darwin.clonefile(from, to, 0) == 0 { return }
	let failure = errno
	guard failure == EXDEV || failure == ENOTSUP else {
		throw NSError(domain: NSPOSIXErrorDomain, code: Int(failure), userInfo: [NSFilePathErrorKey: from])
	}
	try FileManager.default.copyItem(at: source, to: destination)
}

/// Checks that `copy` holds every file of `entries` with its size, and no other file or link besides the manifest.
private func check(_ copy: URL, against entries: [String: Int]) throws {
	// The URL enumerator with its keys prefetched: 0.3 s for p3's 27,000 files, where the path enumerator's attributes
	// took 4 s.
	let keys: Set<URLResourceKey> = [.isRegularFileKey, .isDirectoryKey, .fileSizeKey]
	guard let walk = FileManager.default.enumerator(at: copy, includingPropertiesForKeys: Array(keys)) else {
		throw RuntimeCopyError.missing(".")
	}
	// The enumerator answers real paths (`/private/var/…` for `/var/…`): the base is the real path too (`realpath`;
	// `resolvingSymlinksInPath` strips `/private` instead).
	guard let real = realpath(copy.path(percentEncoded: false), nil) else { throw RuntimeCopyError.missing(".") }
	defer { free(real) }
	var base = String(cString: real)
	if !base.hasSuffix("/") { base += "/" }
	var found = 0
	for case let url as URL in walk {
		let values = try url.resourceValues(forKeys: keys)
		if values.isDirectory == true { continue }
		let full = url.path(percentEncoded: false)
		let path = full.hasPrefix(base) ? String(full.dropFirst(base.count)) : full
		if path == "MANIFEST" { continue }
		guard values.isRegularFile == true, let size = entries[path] else { throw RuntimeCopyError.unlisted(path) }
		guard values.fileSize == size else { throw RuntimeCopyError.missing(path) }
		found += 1
	}
	if found != entries.count {
		let missing = entries.keys.sorted().first {
			!FileManager.default.fileExists(atPath: copy.appending(path: $0).path(percentEncoded: false))
		}
		throw RuntimeCopyError.missing(missing ?? "?")
	}
}

/// Removes the staging folders a crashed copy left in `root`.
private func removeStaging(in root: URL) throws {
	for name in try FileManager.default.contentsOfDirectory(atPath: root.path(percentEncoded: false))
	where name.hasPrefix(".staging-") {
		try FileManager.default.removeItem(at: root.appending(path: name, directoryHint: .isDirectory))
	}
}

/// An exclusive lock on a file, across processes (`flock`), held until released or the process ends.
private struct RuntimeLock {
	private let descriptor: Int32

	init(_ file: URL) throws {
		descriptor = open(file.path(percentEncoded: false), O_RDWR | O_CREAT | O_CLOEXEC, 0o600)
		guard descriptor >= 0 else {
			throw NSError(domain: NSPOSIXErrorDomain, code: Int(errno), userInfo: [NSFilePathErrorKey: file.path])
		}
		while flock(descriptor, LOCK_EX) != 0 {
			guard errno == EINTR else {
				let failure = errno
				close(descriptor)
				throw NSError(domain: NSPOSIXErrorDomain, code: Int(failure), userInfo: [NSFilePathErrorKey: file.path])
			}
		}
	}

	func release() {
		close(descriptor)
	}
}
