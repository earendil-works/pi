import Darwin

/// Takes the quarantine (`com.apple.quarantine`) off a file the app copied out of its own bundle.
///
/// The move's copy of the app (AppLocation.swift) would be translocated again, and the runtime copy's executables
/// (Runtime.swift) assessed by Gatekeeper on their own. Each caller chooses the files; this is the one way to take it
/// off. In `Pi/`, beside Runtime.swift: the scripts compile the runtime copy alone with the files it needs, from one
/// folder.
enum Quarantine {
	/// Why a file kept its quarantine.
	struct Kept: Error, Equatable {
		/// The `errno` of the call that failed.
		let code: Int32

		/// The failure as the system says it (`Operation not permitted`).
		var reason: String { String(cString: strerror(code)) }
	}

	/// Takes the quarantine off the file or folder at `path`; a link is left as it is (the attribute is the link's
	/// own, and a link is never followed).
	///
	/// A file or folder without its owner's write bit keeps its attributes: it is made writable for the removal, then
	/// given its mode back. Modes change through `lchmod`, so a link put in the file's place after its `lstat` is not
	/// followed.
	static func remove(at path: String) throws(Kept) {
		var status = stat()
		guard lstat(path, &status) == 0 else { throw Kept(code: errno) }
		if status.st_mode & S_IFMT == S_IFLNK { return }
		guard let first = removalFailure(at: path) else { return }
		let mode = status.st_mode & 0o7777
		guard first == EACCES || first == EPERM else { throw Kept(code: first) }
		guard lchmod(path, mode | S_IWUSR) == 0 else { throw Kept(code: errno) }
		let second = removalFailure(at: path)
		guard lchmod(path, mode) == 0 else { throw Kept(code: errno) }
		if let second { throw Kept(code: second) }
	}

	/// Removes the attribute at `path`, a link's own: nil once it is gone (also when it was never there), else the
	/// `errno` of the removal.
	private static func removalFailure(at path: String) -> Int32? {
		if removexattr(path, "com.apple.quarantine", XATTR_NOFOLLOW) == 0 { return nil }
		let failure = errno
		return failure == ENOATTR ? nil : failure
	}
}
