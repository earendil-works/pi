// The copies of the app's payload the Pi runs from (ERNDL-1375): Node and p4, which the app carries in
// `Contents/Resources/runtime/`, never run from the bundle (ERNDL-1197, Q7: an update swaps the bundle while the Pi
// runs). The payload is copied into `<root>/<key>/`, the key being the sha256 of its manifest (`MANIFEST`, written by
// `scripts/sign-app.sh`: one line `<sha256> <size> <path>` per file), so an unchanged payload is never copied twice and
// the lifecycle and the updater name a copy by its key. The root is the caller's (ERNDL-1197:
// `~/Library/Application Support/Pi/Runtime/`, kept out of Time Machine: the bundle makes a copy again); besides the
// copies it holds the updater's `Current` link and records, and the lock below. A copy touches nothing there but its
// own staging folders and its key's folder.
//
// The copy is a clone of the payload's folder: one `clonefile`, under 1 s for p4's 28,000 files on an M2, where cloning
// them one by one took 12 s. Across volumes, where APFS cannot clone, it is copied file by file instead (`copyItem`:
// 97 s from the app's mounted, compressed DMG on an M2, measured before the payload carried pi-env's daemons), and then
// every file's hash is checked too: a copy file by file is no snapshot of a folder an update may replace meanwhile. It
// is made in a staging folder, checked (every file the manifest lists, with its size, and nothing else) and renamed
// into place, under a lock (`<root>/.lock`, `flock`; the updater's switch takes it too, `withRuntimeLock`), so two app
// instances make one copy, and a folder under a key is always a complete copy: the rename is the copy's last step, and
// a removal renames a copy away before it deletes it. What a crash leaves (a staging folder, half copied or half
// deleted) the next copy clears. The check of a clone reads no file's bytes (6 s for the payload's 380 MiB before
// pi-env's daemons; about 420 MiB with them): the bundle's signature covers them, and the clone shares them. The smoke
// test checks the hashes. The copy's executables carry no quarantine (`unquarantine`).

import CryptoKit
import Darwin
import Foundation

/// Node's path in a payload.
private let nodePath = "node/bin/node"

/// The p4 command's path in a payload.
private let p4Path = "p4/node_modules/@earendil-works/p4/dist/p4.js"

/// A copy of the payload, ready to run.
public struct RuntimeCopy: Sendable, Equatable {
	/// The sha256 of the payload's manifest, in hex: the name of the copy's folder.
	public let key: String
	/// The copy's folder.
	public let directory: URL
	/// The build the copy holds (its `build.json`).
	public let build: RuntimeBuild

	/// The copy's Node.
	public var node: URL { directory.appending(path: nodePath, directoryHint: .notDirectory) }

	/// The copy's p4 command, which the copy's Node runs.
	public var p4: URL { directory.appending(path: p4Path, directoryHint: .notDirectory) }
}

/// Which build a payload is, as `scripts/payload.sh` writes it into its `build.json`.
public struct RuntimeBuild: Sendable, Equatable, Decodable {
	/// The commit the app and its p4 were built from, with `-dirty` when the checkout had changes.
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
	/// The manifest does not list a file every copy needs: its build, Node or p4.
	case incompleteManifest(String)
	/// The copy lacks a file the manifest lists.
	case missing(String)
	/// The copy holds a file the manifest lists with another size, or, checked by hash, other bytes.
	case differs(String)
	/// The copy holds a file or a link the manifest does not list.
	case unlisted(String)
	/// The copy's `build.json` is not readable.
	case noBuild
	/// A key to remove is not 64 lowercase hex digits.
	case notAKey(String)
	/// The payload changed while it was copied (the app was replaced under it): the copy is dropped, and the next
	/// call copies the payload as it is then.
	case changed
	/// The quarantine could not be taken off the copy's file.
	case quarantined(String)
	/// The copy's Node is not executable: the copy could not run.
	case notExecutable(String)
}

/// The copy of `payload` in `root`, made now unless it is there: `payload` is a folder with a `MANIFEST`, `root` the
/// folder that keeps the copies (made when missing, and kept out of Time Machine).
///
/// It blocks: about 1 s for p4's payload on an M2, and longer while another process copies; never call it on
/// the main actor.
public func copyRuntime(from payload: URL, into root: URL) throws -> RuntimeCopy {
	let manifestURL = payload.appending(path: "MANIFEST", directoryHint: .notDirectory)
	guard let manifest = try? Data(contentsOf: manifestURL) else { throw RuntimeCopyError.noManifest(manifestURL) }
	return try copyRuntime(manifest: manifest, from: payload, into: root)
}

/// `copyRuntime(from:into:)` with the payload's manifest as read before the lock: what the key is made of.
func copyRuntime(manifest: Data, from payload: URL, into root: URL) throws -> RuntimeCopy {
	let key = SHA256.hash(data: manifest).map { String(format: "%02x", $0) }.joined()
	try makeRoot(root)
	let lock = try RuntimeLock(root)
	defer { lock.release() }
	// Also when the copy is there: a crashed copy of another payload would otherwise stay as long as this one is used.
	removeStaging(in: root)
	let directory = root.appending(path: key, directoryHint: .isDirectory)
	if !FileManager.default.fileExists(atPath: directory.path(percentEncoded: false)) {
		let entries = try manifestEntries(manifest)
		let staging = stagingFolder(in: root)
		do {
			let cloned = try clone(payload, to: staging)
			// The key comes from the manifest read before the clone: an app replaced in between (an update) would put
			// another build under it. The staged manifest is the one the check holds the copy to.
			guard (try? Data(contentsOf: staging.appending(path: "MANIFEST"))) == manifest else {
				throw RuntimeCopyError.changed
			}
			let executables = try check(staging, against: entries)
			// Its bytes are right, but a Node that lost its mode would be reused under the key and never start.
			guard executables.contains(nodePath) else { throw RuntimeCopyError.notExecutable(nodePath) }
			if !cloned { try checkHashes(staging, against: entries) }
			try unquarantine(executables, in: staging)
			_ = try runtimeBuild(in: staging)
			try FileManager.default.moveItem(at: staging, to: directory)
		} catch {
			removeStagingFolder(staging)
			throw error
		}
	}
	return RuntimeCopy(key: key, directory: directory, build: try runtimeBuild(in: directory))
}

/// Removes the copy `key` from `root`, if there, under the lock.
///
/// For the updater's pruning (ERNDL-1197); inside `withRuntimeLock`, use the `removeCopy` it hands its body.
public func removeRuntimeCopy(_ key: String, from root: URL) throws {
	try checkKey(key)
	guard FileManager.default.fileExists(atPath: root.path(percentEncoded: false)) else { return }
	try withRuntimeLock(root) { removeCopy in try removeCopy(key) }
}

/// Runs `body` holding the lock of the copies in `root` (made when missing), which `copyRuntime` takes too: the
/// updater's switch writes its `Current` link and records and prunes under it, so no copy is made or cleared
/// halfway through (ERNDL-1197).
///
/// `body` gets `removeCopy`, which removes a copy by its key and, as a parameter, cannot outlive the lock. It blocks
/// until the lock is free, and is not reentrant: `body` must not call `withRuntimeLock`, `copyRuntime` or
/// `removeRuntimeCopy` for the same root, which would wait for the lock it holds.
public func withRuntimeLock<T>(
	_ root: URL, _ body: (_ removeCopy: (_ key: String) throws -> Void) throws -> T
) throws -> T {
	try makeRoot(root)
	let lock = try RuntimeLock(root)
	defer { lock.release() }
	return try body { key in try removeCopy(key, from: root) }
}

/// Removes the copy `key` from `root`, if there, its lock held: renamed away, which removes it (no folder under a key
/// is ever half deleted), then deleted as far as it can be (what stays, the next copy clears).
private func removeCopy(_ key: String, from root: URL) throws {
	try checkKey(key)
	let directory = root.appending(path: key, directoryHint: .isDirectory)
	guard FileManager.default.fileExists(atPath: directory.path(percentEncoded: false)) else { return }
	let away = stagingFolder(in: root)
	try FileManager.default.moveItem(at: directory, to: away)
	removeStagingFolder(away)
}

/// Refuses a key that is not 64 lowercase hex digits: never a path, since the updater reads keys from a file of its
/// own, and `../Backups` would remove another folder.
private func checkKey(_ key: String) throws {
	guard key.count == 64, key.allSatisfy(\.isLowercaseHexDigit) else { throw RuntimeCopyError.notAKey(key) }
}

/// `root`, made when missing and kept out of Time Machine: about 420 MiB a copy (with pi-env's daemons, 2026-12-08),
/// which the bundle can always make again.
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

/// The build in the `build.json` of `directory`.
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

/// A file the manifest lists: its size and sha256 (lowercase hex).
private struct ManifestEntry {
	let size: Int
	let sha256: Substring
}

/// The manifest's files by path, relative to the payload.
///
/// Each line is a lowercase hex sha256, a size and a path that is relative, stays inside the payload and is listed
/// once; the build, Node and p4 are among them. The manifest is the bundle's, sealed by its signature, but one that
/// could name a file elsewhere or run nothing is refused all the same.
private func manifestEntries(_ manifest: Data) throws -> [String: ManifestEntry] {
	var entries: [String: ManifestEntry] = [:]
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
			entries.updateValue(ManifestEntry(size: size, sha256: fields[0]), forKey: path) == nil
		else { throw RuntimeCopyError.badManifest(line: index + 1) }
	}
	for path in ["build.json", nodePath, p4Path] where entries[path] == nil {
		throw RuntimeCopyError.incompleteManifest(path)
	}
	return entries
}

extension Character {
	/// Whether this is one of `0-9a-f`.
	fileprivate var isLowercaseHexDigit: Bool { isASCII && (isNumber || ("a"..."f").contains(self)) }
}

/// Clones the folder of `source` to `destination` in one call, answering true; across volumes, where APFS cannot clone,
/// copies it, answering false.
private func clone(_ source: URL, to destination: URL) throws -> Bool {
	// Without the trailing slash of a folder's URL: `clonefile` reads one on its destination as a folder that exists.
	let (from, to) = (source.standardizedFileURL.path, destination.standardizedFileURL.path)
	if Darwin.clonefile(from, to, 0) == 0 { return true }
	let failure = errno
	guard failure == EXDEV || failure == ENOTSUP else {
		throw NSError(domain: NSPOSIXErrorDomain, code: Int(failure), userInfo: [NSFilePathErrorKey: from])
	}
	try FileManager.default.copyItem(at: source, to: destination)
	return false
}

/// Checks that `copy` holds every file of `entries` with its size, and no other file or link besides the manifest;
/// answers its executable files.
private func check(_ copy: URL, against entries: [String: ManifestEntry]) throws -> [String] {
	// The URL enumerator with its keys prefetched: 0.3 s for p4's 28,000 files, where the path enumerator's attributes
	// took 4 s.
	let keys: Set<URLResourceKey> = [.isRegularFileKey, .isDirectoryKey, .fileSizeKey, .isExecutableKey]
	guard
		let walk = FileManager.default.enumerator(
			at: copy, includingPropertiesForKeys: Array(keys), options: [.producesRelativePathURLs])
	else { throw RuntimeCopyError.missing(".") }
	var unseen = Set(entries.keys)
	var executables: [String] = []
	for case let url as URL in walk {
		let values = try url.resourceValues(forKeys: keys)
		if values.isDirectory == true { continue }
		let path = url.relativePath
		if path == "MANIFEST" { continue }
		guard values.isRegularFile == true, let entry = entries[path] else { throw RuntimeCopyError.unlisted(path) }
		guard values.fileSize == entry.size else { throw RuntimeCopyError.differs(path) }
		if values.isExecutable == true { executables.append(path) }
		unseen.remove(path)
	}
	if let missing = unseen.min() { throw RuntimeCopyError.missing(missing) }
	return executables
}

/// Checks every file of `entries` in `copy` against its sha256: for a copy made file by file (6 s for p4's payload).
///
/// Each file is read in pieces of 1 MiB, so the largest (Node, 140 MiB) never sits in memory whole.
private func checkHashes(_ copy: URL, against entries: [String: ManifestEntry]) throws {
	for (path, entry) in entries {
		let file = try FileHandle(forReadingFrom: copy.appending(path: path))
		defer { try? file.close() }
		var hasher = SHA256()
		// Each piece in a pool of its own: without it, the pieces Foundation reads stay until the walk ends (a peak
		// footprint of 330 MiB for the payload, 4.5 MiB with it; measured).
		while try autoreleasepool(invoking: {
			guard let piece = try file.read(upToCount: 1 << 20), !piece.isEmpty else { return false }
			hasher.update(data: piece)
			return true
		}) {}
		let hash = hasher.finalize().map { String(format: "%02x", $0) }.joined()
		guard hash == entry.sha256 else { throw RuntimeCopyError.differs(path) }
	}
}

/// Takes the quarantine off the files `paths` of `copy`.
///
/// An app opened from a download carries `com.apple.quarantine` on every file of its bundle, and a clone keeps it;
/// Gatekeeper then assesses the copy's Node on its own when it is executed, outside the app it was notarized with, and
/// a Node signed ad hoc was killed on its first start (measured). The app itself passed Gatekeeper before it ran, and
/// the copy holds the bytes it was assessed with. Only the executable files (17 of 28,475 with pi-env's daemons,
/// 2026-12-08): Gatekeeper assesses what is executed, and taking it off every file cost 4 s (measured).
private func unquarantine(_ paths: [String], in copy: URL) throws {
	for path in paths {
		let file = copy.appending(path: path).path(percentEncoded: false)
		if removexattr(file, "com.apple.quarantine", XATTR_NOFOLLOW) == 0 || errno == ENOATTR { continue }
		// A file without its owner's write bit (`0555`) keeps its attributes too: write it for the removal, then
		// give it its mode back.
		var status = stat()
		guard errno == EACCES || errno == EPERM, lstat(file, &status) == 0,
			chmod(file, (status.st_mode & 0o7777) | S_IWUSR) == 0
		else { throw RuntimeCopyError.quarantined(path) }
		let removed = removexattr(file, "com.apple.quarantine", XATTR_NOFOLLOW) == 0 || errno == ENOATTR
		guard chmod(file, status.st_mode & 0o7777) == 0, removed else { throw RuntimeCopyError.quarantined(path) }
	}
}

/// Removes the staging folders a crashed copy or removal left in `root`, as far as it can (`removeStagingFolder`).
private func removeStaging(in root: URL) {
	guard let names = try? FileManager.default.contentsOfDirectory(atPath: root.path(percentEncoded: false)) else {
		return
	}
	for name in names where name.hasPrefix(".staging-") {
		removeStagingFolder(root.appending(path: name, directoryHint: .isDirectory))
	}
}

/// Removes one of the app's staging folders as far as it can: a readable folder in it without its owner's write bit
/// (`0555`, as npm can leave one) is made writable again, never a file or a link, whose mode is not the removal's
/// business and may be another name's (a hard link) or another folder's.
///
/// A folder its owner cannot read (`0000`, made so by a person) stays: changing it by its path would follow a link put
/// in its place. What still stays never stops a copy, which stages under a name of its own.
private func removeStagingFolder(_ folder: URL) {
	if (try? FileManager.default.removeItem(at: folder)) != nil { return }
	// Without a trailing slash: with one, the path names a link's target, and its mode would be changed.
	guard makeWritable(folder.standardizedFileURL.path) else { return }
	// A folder is made writable as the walk reaches it, before the walk reads it.
	if let walk = FileManager.default.enumerator(at: folder, includingPropertiesForKeys: [.isDirectoryKey]) {
		for case let url as URL in walk where (try? url.resourceValues(forKeys: [.isDirectoryKey]))?.isDirectory == true
		{
			_ = makeWritable(url.standardizedFileURL.path)
		}
	}
	try? FileManager.default.removeItem(at: folder)
}

/// Gives the folder at `path` the mode `0700`, if it is a folder and not a link (opened so, then changed through its
/// descriptor: no link put in its place meanwhile is followed); answers whether it did.
private func makeWritable(_ path: String) -> Bool {
	let descriptor = open(path, O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC)
	guard descriptor >= 0 else { return false }
	defer { close(descriptor) }
	return fchmod(descriptor, 0o700) == 0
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
