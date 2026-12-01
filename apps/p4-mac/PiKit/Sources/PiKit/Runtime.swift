// The copies of the app's payload the Pi runs from (ERNDL-1375): Node and p3, which the app carries in
// `Contents/Resources/runtime/`, never run from the bundle (ERNDL-1197, Q7: an update swaps the bundle while the Pi
// runs). The payload is copied into `<root>/<key>/`, the key being the sha256 of its manifest (`MANIFEST`, written by
// `scripts/sign-app.sh`: one line `<sha256> <size> <path>` per file), so an unchanged payload is never copied twice and
// the lifecycle and the updater name a copy by its key. The root is the caller's (ERNDL-1197:
// `~/Library/Application Support/Pi/Runtime/`, kept out of Time Machine: the bundle makes a copy again); besides the
// copies it holds the updater's `Current` link and records, and the lock below. A copy touches nothing there but its
// own staging folders and its key's folder.
//
// The copy is a clone of the payload's folder: one `clonefile`, under 1 s for p3's 27,000 files on an M2, where cloning
// them one by one took 12 s. Across volumes, where APFS cannot clone, it is copied file by file instead (`copyItem`,
// about as slow as cloning them one by one, or slower). It is made in a staging folder, checked (every file the
// manifest lists, with its size, and nothing else) and renamed into place, under a lock (`<root>/.lock`, `flock`; the
// updater's switch takes it too, `withRuntimeLock`), so two app instances make one copy, and a folder under a key is
// always a complete copy: the rename is the copy's last step, and a removal renames a copy away before it deletes it.
// What a crash leaves (a staging folder, half copied or half deleted) the next copy clears. The check reads no file's
// bytes (5 s for the payload's 234 MB): the bundle's signature covers them, and the clone shares them. The smoke test
// checks the hashes. The copy's executables carry no quarantine (`unquarantine`).
import CryptoKit
import Darwin
import Foundation

/// A copy of the payload, ready to run.
public struct RuntimeCopy: Sendable, Equatable {
	/// The sha256 of the payload's manifest, in hex: the name of the copy's folder.
	public let key: String
	/// The copy's folder.
	public let directory: URL
	/// The build the copy holds (its `build.json`).
	public let build: RuntimeBuild

	/// The copy's Node.
	public var node: URL { directory.appending(path: "node/bin/node", directoryHint: .notDirectory) }

	/// The copy's p3 command, which the copy's Node runs.
	public var p3: URL {
		directory.appending(path: "p3/node_modules/@earendil-works/p3/dist/p3.js", directoryHint: .notDirectory)
	}
}

/// Which build a payload is, as `scripts/payload.sh` writes it into its `build.json`.
public struct RuntimeBuild: Sendable, Equatable, Decodable {
	/// The commit the app and its p3 were built from.
	public let commit: String
	/// When that commit was made, UTC.
	public let committedAt: Date
	/// Node's version (`v26.13.1`).
	public let node: String
}

/// Why a payload was not copied.
public enum RuntimeCopyError: Error, Equatable {
	/// The payload has no manifest, or one that is not readable.
	case noManifest(URL)
	/// A line of the manifest is not `<sha256> <size> <path>` with a relative path inside the payload, listed once
	/// (1-based).
	case badManifest(line: Int)
	/// The manifest does not list a file every copy needs: its build, Node or p3.
	case unlisted(required: String)
	/// The copy lacks a file the manifest lists.
	case missing(String)
	/// The copy holds a file the manifest lists with another size.
	case differs(String)
	/// The copy holds a file or a link the manifest does not list.
	case unlisted(String)
	/// The copy's `build.json` is not readable.
	case noBuild
	/// A key to remove is not 64 lowercase hex digits.
	case notAKey(String)
}

/// The copy of `payload` in `root`, made now unless it is there: `payload` is a folder with a `MANIFEST`, `root` the
/// folder that keeps the copies (made when missing, and kept out of Time Machine). It blocks: about 2 s for p3's
/// payload, and longer while another process copies; never call it on the main actor.
public func copyRuntime(from payload: URL, into root: URL) throws -> RuntimeCopy {
	let manifestURL = payload.appending(path: "MANIFEST", directoryHint: .notDirectory)
	guard let manifest = try? Data(contentsOf: manifestURL) else { throw RuntimeCopyError.noManifest(manifestURL) }
	let key = SHA256.hash(data: manifest).map { String(format: "%02x", $0) }.joined()
	try makeRoot(root)
	let lock = try RuntimeLock(root)
	defer { lock.release() }
	// Also when the copy is there: a crashed copy of another payload would otherwise stay as long as this one is used.
	try removeStaging(in: root)
	let directory = root.appending(path: key, directoryHint: .isDirectory)
	if !FileManager.default.fileExists(atPath: directory.path(percentEncoded: false)) {
		let entries = try manifestEntries(manifest)
		let staging = stagingFolder(in: root)
		do {
			try clone(payload, to: staging)
			unquarantine(try check(staging, against: entries), in: staging)
			_ = try runtimeBuild(in: staging)
			try FileManager.default.moveItem(at: staging, to: directory)
		} catch {
			try? FileManager.default.removeItem(at: staging)
			throw error
		}
	}
	return RuntimeCopy(key: key, directory: directory, build: try runtimeBuild(in: directory))
}

/// Removes the copy `key` from `root`, if there, under the lock. For the updater's pruning (ERNDL-1197); inside
/// `withRuntimeLock`, use `LockedRuntimeRoot.removeCopy`.
public func removeRuntimeCopy(_ key: String, from root: URL) throws {
	guard FileManager.default.fileExists(atPath: root.path(percentEncoded: false)) else { return }
	try withRuntimeLock(root) { try $0.removeCopy(key) }
}

/// Runs `body` holding the lock of the copies in `root` (made when missing), which `copyRuntime` takes too: the
/// updater's switch writes its `Current` link and records and prunes under it, so no copy is made or cleared halfway
/// through (ERNDL-1197). It blocks until the lock is free. `body` must not call `copyRuntime` or `removeRuntimeCopy`,
/// which would wait for the lock it holds.
public func withRuntimeLock<T>(_ root: URL, _ body: (LockedRuntimeRoot) throws -> T) throws -> T {
	try makeRoot(root)
	let lock = try RuntimeLock(root)
	defer { lock.release() }
	return try body(LockedRuntimeRoot(root: root))
}

/// The root of the copies while its lock is held: valid only inside `withRuntimeLock`'s body, which it must not leave.
public struct LockedRuntimeRoot {
	/// The root.
	public let root: URL

	/// Removes the copy `key`, if there: renamed away first, so no folder under a key is ever half deleted, then
	/// deleted (what a crash leaves, the next copy clears). A key is 64 lowercase hex digits, never a path: the updater
	/// reads keys from a file of its own, and `../Backups` would remove another folder.
	public func removeCopy(_ key: String) throws {
		guard key.count == 64, key.allSatisfy(\.isLowercaseHexDigit) else { throw RuntimeCopyError.notAKey(key) }
		let directory = root.appending(path: key, directoryHint: .isDirectory)
		guard FileManager.default.fileExists(atPath: directory.path(percentEncoded: false)) else { return }
		let away = stagingFolder(in: root)
		try FileManager.default.moveItem(at: directory, to: away)
		try FileManager.default.removeItem(at: away)
	}
}

/// `root`, made when missing and kept out of Time Machine: about 230 MB a copy, which the bundle can always make again.
private func makeRoot(_ root: URL) throws {
	try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
	var values = URLResourceValues()
	values.isExcludedFromBackup = true
	var url = root
	try url.setResourceValues(values)
}

/// A new staging folder's place in `root`.
private func stagingFolder(in root: URL) -> URL {
	root.appending(path: ".staging-\(UUID().uuidString)", directoryHint: .isDirectory)
}

/// The build in `directory`'s `build.json`.
private func runtimeBuild(in directory: URL) throws -> RuntimeBuild {
	guard let data = try? Data(contentsOf: directory.appending(path: "build.json", directoryHint: .notDirectory)),
		let build = try? runtimeBuildDecoder.decode(RuntimeBuild.self, from: data)
	else { throw RuntimeCopyError.noBuild }
	return build
}

/// The decoder of `build.json`: its time is ISO 8601.
private let runtimeBuildDecoder: JSONDecoder = {
	let decoder = JSONDecoder()
	decoder.dateDecodingStrategy = .iso8601
	return decoder
}()

/// The manifest's files: size by path, relative to the payload. Each line is a lowercase hex sha256, a size and a path
/// that is relative, stays inside the payload and is listed once; the build, Node and p3 are among them. The manifest
/// is the bundle's, sealed by its signature, but one that could name a file elsewhere or run nothing is refused all the
/// same.
private func manifestEntries(_ manifest: Data) throws -> [String: Int] {
	var entries: [String: Int] = [:]
	let lines = String(decoding: manifest, as: UTF8.self).split(separator: "\n", omittingEmptySubsequences: false)
	for (index, line) in lines.enumerated() {
		if line.isEmpty, index == lines.count - 1 { break }
		let fields = line.split(separator: " ", maxSplits: 2, omittingEmptySubsequences: false)
		guard fields.count == 3, fields[0].count == 64, fields[0].allSatisfy(\.isLowercaseHexDigit),
			let size = Int(fields[1]), size >= 0
		else { throw RuntimeCopyError.badManifest(line: index + 1) }
		let path = String(fields[2])
		let parts = path.split(separator: "/", omittingEmptySubsequences: false)
		guard !path.hasPrefix("/"), !parts.contains(where: { $0.isEmpty || $0 == "." || $0 == ".." }),
			entries.updateValue(size, forKey: path) == nil
		else { throw RuntimeCopyError.badManifest(line: index + 1) }
	}
	for path in ["build.json", "node/bin/node", "p3/node_modules/@earendil-works/p3/dist/p3.js"]
	where entries[path] == nil {
		throw RuntimeCopyError.unlisted(required: path)
	}
	return entries
}

extension Character {
	/// Whether this is one of `0-9a-f`.
	fileprivate var isLowercaseHexDigit: Bool { isASCII && (isNumber || ("a"..."f").contains(self)) }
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

/// Checks that `copy` holds every file of `entries` with its size, and no other file or link besides the manifest;
/// answers its executable files.
private func check(_ copy: URL, against entries: [String: Int]) throws -> [String] {
	// The URL enumerator with its keys prefetched: 0.3 s for p3's 27,000 files, where the path enumerator's attributes
	// took 4 s.
	let keys: Set<URLResourceKey> = [.isRegularFileKey, .isDirectoryKey, .fileSizeKey, .isExecutableKey]
	guard let walk = FileManager.default.enumerator(
		at: copy, includingPropertiesForKeys: Array(keys), options: [.producesRelativePathURLs])
	else { throw RuntimeCopyError.missing(".") }
	var found = 0
	var executables: [String] = []
	for case let url as URL in walk {
		let values = try url.resourceValues(forKeys: keys)
		if values.isDirectory == true { continue }
		let path = url.relativePath
		if path == "MANIFEST" { continue }
		guard values.isRegularFile == true, let size = entries[path] else { throw RuntimeCopyError.unlisted(path) }
		guard values.fileSize == size else { throw RuntimeCopyError.differs(path) }
		if values.isExecutable == true { executables.append(path) }
		found += 1
	}
	// Every file counted is listed, and each once: fewer found than listed means a listed file is not there.
	if found < entries.count {
		let missing = entries.keys.sorted().first {
			!FileManager.default.fileExists(atPath: copy.appending(path: $0).path(percentEncoded: false))
		}!
		throw RuntimeCopyError.missing(missing)
	}
	return executables
}

/// Takes the quarantine off the files `paths` of `copy`. An app opened from a download carries
/// `com.apple.quarantine` on every file of its bundle, and a clone keeps it; Gatekeeper then assesses the copy's Node
/// on its own when it is executed, outside the app it was notarized with, and a Node signed ad hoc was killed on its
/// first start (measured). The app itself passed Gatekeeper before it ran, and the copy holds the bytes it was assessed
/// with. Only the executable files (11 of 27,000): Gatekeeper assesses what is executed, and taking it off every file
/// cost 4 s (measured).
private func unquarantine(_ paths: [String], in copy: URL) {
	for path in paths {
		removexattr(copy.appending(path: path).path(percentEncoded: false), "com.apple.quarantine", XATTR_NOFOLLOW)
	}
}

/// Removes the staging folders a crashed copy or removal left in `root`.
private func removeStaging(in root: URL) throws {
	for name in try FileManager.default.contentsOfDirectory(atPath: root.path(percentEncoded: false))
	where name.hasPrefix(".staging-") {
		try FileManager.default.removeItem(at: root.appending(path: name, directoryHint: .isDirectory))
	}
}

/// The lock of the copies in a root, across processes (`flock` on `<root>/.lock`), held until released or the
/// process ends.
private struct RuntimeLock {
	private let descriptor: Int32

	init(_ root: URL) throws {
		let file = root.appending(path: ".lock", directoryHint: .notDirectory).path(percentEncoded: false)
		descriptor = open(file, O_RDWR | O_CREAT | O_CLOEXEC, 0o600)
		guard descriptor >= 0 else {
			throw NSError(domain: NSPOSIXErrorDomain, code: Int(errno), userInfo: [NSFilePathErrorKey: file])
		}
		while flock(descriptor, LOCK_EX) != 0 {
			guard errno == EINTR else {
				let failure = errno
				close(descriptor)
				throw NSError(domain: NSPOSIXErrorDomain, code: Int(failure), userInfo: [NSFilePathErrorKey: file])
			}
		}
	}

	func release() {
		close(descriptor)
	}
}
