// Where the app runs, and how it moves to Applications (owner, 2026-12-05, ERNDL-1198; the offer at launch is
// AppMove.swift's): an app opened from its mounted disk image, or from a path macOS translocated it to (a quarantined
// app the person never moved in the Finder, run from a random read-only place), is on a read-only volume. From there
// copying its runtime crosses volumes, file by file with every hash checked: 97 s from the mounted DMG on an M2
// (2026-12-05), against about 1 s for one APFS clone from Applications.
//
// The move copies the bundle with `ditto` (25 to 27 s out of the mounted DMG, measured 2026-12-09) into a staging name
// beside the destination, takes the quarantine off every file of the copy (it would have macOS translocate the copy
// again: the person did not move it in the Finder; `ditto --noqtn` keeps it, measured on macOS 27.2), then renames it
// into place: no half-copied app is ever there. A copy of this app already there (the same bundle id) goes to the
// Trash first, unless it runs; any other app there is never touched, and stops the move: p2's `Pi.app`
// (`com.earendil.pi`) has this app's name. Both are asked again once the copy is ready (the copy takes half a minute,
// in which the person may open or replace what is there). Then the moved app is
// started once this one quit, and the disk image is ejected; a translocated original stays where it is (finding it
// needs a private Security call).

import AppKit
import Darwin
import Foundation

/// Why the move did not happen.
enum AppMoveError: Error, Equatable {
	/// An app at the destination runs: the person quits it first.
	case running(URL)
	/// Another app is at the destination (another bundle id, or none: no app this one may replace): it is left as it
	/// is.
	///
	/// p2's `Pi.app` (`com.earendil.pi`) is one, at the same path as this app's.
	case otherApp(URL, bundleID: String?)
	/// `ditto` did not copy the app: its last line, or how it ended.
	case copyFailed(String)
	/// A file of the copy kept its quarantine: its path and why.
	case quarantineKept(String)
}

extension AppMoveError: LocalizedError {
	/// The move's failure as the alert says it: the app's own reasons in its words, a failed step's line as given.
	var errorDescription: String? {
		switch self {
		case .running(let app):
			String(
				localized: "Quit the Pi in \(app.deletingLastPathComponent().standardizedFileURL.path) first.",
				bundle: .module)
		case .otherApp(let app, _):
			String(
				localized: "Another app is at \(app.standardizedFileURL.path). It was left as it is.", bundle: .module)
		case .copyFailed(let line), .quarantineKept(let line): line
		}
	}
}

enum AppLocation {
	/// Whether the app at `bundle` runs from a read-only volume: its disk image, or a translocated path.
	///
	/// Asked of the file system itself: Foundation's `volumeIsReadOnly` says false for the sealed
	/// system volume (measured).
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

	/// Copies the app at `bundle` into `folder`, under `name` (its own by default), without its quarantine: a staging
	/// copy first, then a copy of itself already there (if any) to the Trash, then the rename.
	///
	/// Only a copy of itself is replaced, an app of the same bundle id, and not while it runs (`isRunning` says whether
	/// an app at a path runs; the default reads `NSWorkspace.runningApplications` off the main thread, which the SDK
	/// documents as thread-safe); anything else there stops the move, untouched (`otherApp`). Off the caller's actor
	/// (`@concurrent`): the walk that takes the quarantine off, the trash and the rename block their thread.
	@concurrent static func move(
		_ bundle: URL, into folder: URL, named name: String? = nil, isRunning: (URL) -> Bool = AppLocation.isRunning
	) async throws -> URL {
		let destination = folder.appending(path: name ?? bundle.lastPathComponent, directoryHint: .isDirectory)
		let own = bundleID(of: bundle)
		// Whether something is at the destination, once it is shown to be a copy of this app that does not run.
		func replaceable() throws -> Bool {
			guard FileManager.default.fileExists(atPath: destination.path(percentEncoded: false)) else { return false }
			let there = bundleID(of: destination)
			guard let own, there == own else { throw AppMoveError.otherApp(destination, bundleID: there) }
			if isRunning(destination) { throw AppMoveError.running(destination) }
			return true
		}
		// Asked before the copy too: what stops the move stops it before half a minute is spent on it.
		_ = try replaceable()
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
			try unquarantine(staging)
			// Asked again: the copy took half a minute, in which the person may have opened or replaced what is there.
			if try replaceable() { try FileManager.default.trashItem(at: destination, resultingItemURL: nil) }
			try FileManager.default.moveItem(at: staging, to: destination)
		} catch {
			try? FileManager.default.removeItem(at: staging)
			throw error
		}
		return destination
	}

	/// The bundle id in the `Contents/Info.plist` of the app at `app`, read from the file; nil when it has none.
	///
	/// From the file, not `Bundle`: it keeps what it read once, also of an app since replaced.
	static func bundleID(of app: URL) -> String? {
		let plist = app.appending(path: "Contents/Info.plist")
		guard let data = try? Data(contentsOf: plist),
			let info = try? PropertyListSerialization.propertyList(from: data, format: nil) as? [String: Any]
		else { return nil }
		return info["CFBundleIdentifier"] as? String
	}

	/// Takes the quarantine off `folder` and everything in it, links aside (the attribute is the link's own, and a
	/// link is never followed).
	///
	/// A file or folder without its owner's write bit keeps its attributes: it is made writable for the removal, then
	/// given its mode back.
	private static func unquarantine(_ folder: URL) throws {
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
	///
	/// Off the caller's actor (`@concurrent`): the spawn is a system call the main actor need not wait for.
	@concurrent static func relaunch(_ app: URL, ejecting diskImage: URL?, after pid: pid_t = getpid()) async throws {
		// At most a minute's wait for the app's end: a pid taken again by another process ends it too.
		let script = """
			n=0; while kill -0 "$1" 2>/dev/null && [ "$n" -lt 300 ]; do sleep 0.2; n=$((n + 1)); done
			/usr/bin/open "$2"
			[ -z "$3" ] || /usr/bin/hdiutil detach -quiet "$3"
			"""
		_ = try ChildProcess.spawn(
			"/bin/sh",
			["-c", script, "sh", String(pid), app.standardizedFileURL.path, diskImage?.standardizedFileURL.path ?? ""],
			leading: .session)
	}
}
