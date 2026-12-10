// Where the app runs, and how it moves to Applications (owner, 2026-12-05, ERNDL-1198; the offer at launch is
// AppMove.swift's): an app opened from its mounted disk image, or from a path macOS translocated it to (a quarantined
// app the person never moved in the Finder, run from a random read-only place), is on a read-only volume. From there
// copying its runtime crosses volumes, file by file with every hash checked: 97 s from the mounted DMG on an M2
// (2026-12-05), against about 1 s for one APFS clone from Applications.
//
// The move copies the bundle with `ditto` (25 to 27 s out of the mounted DMG, measured 2026-12-09) into a staging name
// beside the destination, takes the quarantine off every file of the copy (it would have macOS translocate the copy
// again: the person did not move it in the Finder; `ditto --noqtn` keeps it, measured on macOS 27.2), then renames it
// into place: no half-copied app is ever there. An app already there goes to the Trash first, unless it runs, asked
// again once the copy is ready (the copy takes half a minute, in which the person may open it). Then the moved app is
// started once this one quit, and the disk image is ejected; a translocated original stays where it is (finding it
// needs a private Security call).
import AppKit
import Darwin
import Foundation

/// Why the move did not happen.
enum AppMoveError: Error, Equatable {
	/// An app at the destination runs: the person quits it first.
	case running(URL)
	/// `ditto` did not copy the app: its last line, or how it ended.
	case copyFailed(String)
	/// A file of the copy kept its quarantine: its path and why.
	case quarantineKept(String)
}

enum AppLocation {
	/// Whether the app at `bundle` runs from a read-only volume: its disk image, or a translocated path. Asked of the
	/// file system itself: Foundation's `volumeIsReadOnly` says false for the sealed system volume (measured).
	static func isReadOnly(_ bundle: URL) -> Bool {
		var volume = statfs()
		return statfs(bundle.path(percentEncoded: false), &volume) == 0 && Int32(volume.f_flags) & MNT_RDONLY != 0
	}

	/// The folder the app moves to: `system` (`/Applications`) when the person may write there, else `Applications`
	/// in `home`, made when missing.
	static func applicationsFolder(
		system: URL = URL(filePath: "/Applications", directoryHint: .isDirectory), home: URL = .homeDirectory
	) throws -> URL {
		if access(system.path(percentEncoded: false), W_OK) == 0 { return system }
		let own = home.appending(path: "Applications", directoryHint: .isDirectory)
		try FileManager.default.createDirectory(at: own, withIntermediateDirectories: true)
		return own
	}

	/// The disk image volume `bundle` runs from, to eject after the move: its volume, unless that is the system's or
	/// a translocation's.
	static func diskImage(of bundle: URL) -> URL? {
		guard isReadOnly(bundle), !bundle.path(percentEncoded: false).contains("/AppTranslocation/"),
			let volume = try? bundle.resourceValues(forKeys: [.volumeURLKey]).volume,
			volume.path(percentEncoded: false) != "/"
		else { return nil }
		return volume
	}

	/// How long the move's copy may take: 25 to 27 s out of the mounted DMG on an M2.
	static let copyDeadline = Duration.seconds(600)

	/// Copies the app at `bundle` into `folder`, under its own name, without its quarantine: a staging copy first, then
	/// the app already there (if any) to the Trash, then the rename. `isRunning` says whether an app at a path runs.
	static func move(
		_ bundle: URL, into folder: URL, isRunning: (URL) -> Bool = AppLocation.isRunning
	) async throws -> URL {
		let destination = folder.appending(path: bundle.lastPathComponent, directoryHint: .isDirectory)
		let there = { FileManager.default.fileExists(atPath: destination.path(percentEncoded: false)) }
		// Asked before the copy too: an app that runs there stops the move before half a minute is spent on it.
		if there(), isRunning(destination) { throw AppMoveError.running(destination) }
		let staging = folder.appending(
			path: ".\(bundle.lastPathComponent)-\(UUID().uuidString)", directoryHint: .isDirectory)
		let outcome = try await ChildProcess.run(
			URL(filePath: "/usr/bin/ditto"), [bundle.standardizedFileURL.path, staging.standardizedFileURL.path],
			deadline: copyDeadline)
		guard outcome.end == .exited(0) else {
			try? FileManager.default.removeItem(at: staging)
			throw AppMoveError.copyFailed(outcome.lastErrorLine ?? "ditto: \(outcome.end)")
		}
		do {
			try await Task.detached { try unquarantine(staging) }.value
			if there() {
				if isRunning(destination) { throw AppMoveError.running(destination) }
				try FileManager.default.trashItem(at: destination, resultingItemURL: nil)
			}
			try FileManager.default.moveItem(at: staging, to: destination)
		} catch {
			try? FileManager.default.removeItem(at: staging)
			throw error
		}
		return destination
	}

	/// Takes the quarantine off `folder` and everything in it, links aside (the attribute is the link's own, and a
	/// link is never followed). A file or folder without its owner's write bit keeps its attributes: it is made
	/// writable for the removal, then given its mode back.
	static func unquarantine(_ folder: URL) throws {
		var paths = [folder.standardizedFileURL.path]
		if let walk = FileManager.default.enumerator(atPath: paths[0]) {
			for case let path as String in walk { paths.append(paths[0] + "/" + path) }
		}
		for path in paths {
			var status = stat()
			guard lstat(path, &status) == 0 else {
				throw AppMoveError.quarantineKept("\(path): \(String(cString: strerror(errno)))")
			}
			if status.st_mode & S_IFMT == S_IFLNK { continue }
			if removexattr(path, "com.apple.quarantine", XATTR_NOFOLLOW) == 0 || errno == ENOATTR { continue }
			guard errno == EACCES || errno == EPERM, chmod(path, (status.st_mode & 0o7777) | S_IWUSR) == 0 else {
				throw AppMoveError.quarantineKept("\(path): \(String(cString: strerror(errno)))")
			}
			let removed = removexattr(path, "com.apple.quarantine", XATTR_NOFOLLOW) == 0 || errno == ENOATTR
			guard chmod(path, status.st_mode & 0o7777) == 0, removed else {
				throw AppMoveError.quarantineKept("\(path): \(String(cString: strerror(errno)))")
			}
		}
	}

	/// Whether an app runs from `app`.
	static func isRunning(_ app: URL) -> Bool {
		let path = app.standardizedFileURL.path
		return NSWorkspace.shared.runningApplications.contains { $0.bundleURL?.standardizedFileURL.path == path }
	}

	/// Starts the app at `app` once this process (`pid`) ended, then ejects `diskImage`, if any: a shell in a session
	/// of its own, so the app's end does not end it (launchd ends what is left in an app's process group).
	static func relaunch(_ app: URL, ejecting diskImage: URL?, after pid: pid_t = getpid()) throws {
		// At most a minute's wait for the app's end: a pid taken again by another process ends it too.
		let script = """
			n=0; while kill -0 "$1" 2>/dev/null && [ "$n" -lt 300 ]; do sleep 0.2; n=$((n + 1)); done
			/usr/bin/open "$2"
			[ -z "$3" ] || /usr/bin/hdiutil detach -quiet "$3"
			"""
		try spawnDetached(
			"/bin/sh",
			["sh", "-c", script, "sh", String(pid), app.standardizedFileURL.path, diskImage?.standardizedFileURL.path ?? ""])
	}

	/// Spawns `path` with `arguments` in a session of its own, its standard streams on `/dev/null`, no other file of
	/// this process open in it.
	private static func spawnDetached(_ path: String, _ arguments: [String]) throws {
		var attributes: posix_spawnattr_t?
		posix_spawnattr_init(&attributes)
		defer { posix_spawnattr_destroy(&attributes) }
		posix_spawnattr_setflags(&attributes, Int16(POSIX_SPAWN_SETSID | POSIX_SPAWN_CLOEXEC_DEFAULT))
		var actions: posix_spawn_file_actions_t?
		posix_spawn_file_actions_init(&actions)
		defer { posix_spawn_file_actions_destroy(&actions) }
		for descriptor: Int32 in [0, 1, 2] {
			posix_spawn_file_actions_addopen(&actions, descriptor, "/dev/null", descriptor == 0 ? O_RDONLY : O_WRONLY, 0)
		}
		let argv = arguments.map { strdup($0) } + [nil]
		defer { for argument in argv { free(argument) } }
		var pid = pid_t()
		let result = posix_spawn(&pid, path, &actions, &attributes, argv, environ)
		guard result == 0 else { throw NSError(domain: NSPOSIXErrorDomain, code: Int(result)) }
	}
}
