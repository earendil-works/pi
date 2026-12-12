// The stand-in programs the tests write (LoginEnvironmentTests' shells, the scripts' tests' `gh` and `hdiutil`).

import Darwin
import Foundation
import Testing

/// Writes `body` to `file` as an executable script of /bin/sh.
func writeShellScript(_ body: String, to file: URL) throws {
	try Data("#!/bin/sh\n\(body)\n".utf8).write(to: file)
	try #require(chmod(file.path(percentEncoded: false), 0o755) == 0)
}
