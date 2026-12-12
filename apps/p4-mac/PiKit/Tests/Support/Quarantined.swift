// The quarantine a browser puts on a download, set and read by the tests of what takes it off (AppLocationTests,
// QuarantineTests, RuntimeTests).

import Darwin

/// Marks `path` (the link itself, for a link) as downloaded, as Safari does; answers whether it could.
func quarantine(_ path: String) -> Bool {
	setxattr(path, "com.apple.quarantine", downloaded, downloaded.utf8.count, 0, XATTR_NOFOLLOW) == 0
}

/// Whether `path` (the link itself, for a link) carries a quarantine.
func isQuarantined(_ path: String) -> Bool {
	getxattr(path, "com.apple.quarantine", nil, 0, 0, XATTR_NOFOLLOW) >= 0
}

/// A quarantine as Safari writes it.
private let downloaded = "0083;00000000;Safari;"
