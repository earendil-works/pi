// Copies a payload as the app does (PiKit's Runtime.swift and the Quarantine.swift it uses, compiled in beside this
// file), for the smoke test: prints the copy's key, its folder and the copy's time in milliseconds, one per line.
//
//   swiftc scripts/copy-runtime.swift PiKit/Sources/Pi/Runtime.swift PiKit/Sources/Pi/Quarantine.swift -o copy-runtime
//   copy-runtime <payload> <root>

import Foundation

@main struct CopyRuntime {
	static func main() throws {
		let arguments = CommandLine.arguments
		guard arguments.count == 3 else {
			FileHandle.standardError.write(Data("usage: copy-runtime <payload> <root>\n".utf8))
			exit(2)
		}
		let clock = ContinuousClock()
		let started = clock.now
		let copy = try copyRuntime(
			from: URL(filePath: arguments[1], directoryHint: .isDirectory),
			into: URL(filePath: arguments[2], directoryHint: .isDirectory))
		let elapsed = started.duration(to: clock.now)
		print(copy.key)
		print(copy.directory.path(percentEncoded: false))
		print(elapsed.components.seconds * 1000 + elapsed.components.attoseconds / 1_000_000_000_000_000)
	}
}
