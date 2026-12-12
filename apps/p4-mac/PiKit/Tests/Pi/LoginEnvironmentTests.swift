// The environment a started Pi runs in (LoginEnvironment.swift): the login shell's, read between markers as a login and
// interactive shell, whatever its profile prints around them, without the shell's own bookkeeping, and started without
// what launchd gives the app as an app; a shell that does not answer within its deadline, or prints no `PATH`, gives
// the app's own environment with the usual tool folders before its `PATH`, as does one that prints one marker only,
// exits before the markers, or is not there.

import Foundation
import Testing

@testable import PiKit

@Suite(.timeLimit(.minutes(1))) struct LoginEnvironmentTests {
	/// A stand-in shell running `body` (sh), in a temporary folder removed by `done`.
	private struct Shell {
		let folder = FileManager.default.temporaryDirectory.appending(path: "login-\(UUID().uuidString)")
		var path: String { folder.appending(path: "shell").path(percentEncoded: false) }

		init(_ body: String) throws {
			try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
			try Data("#!/bin/sh\n\(body)\n".utf8).write(to: URL(filePath: path))
			try #require(chmod(path, 0o755) == 0)
		}

		func done() {
			try? FileManager.default.removeItem(at: folder)
		}
	}

	@Test func theShellsEnvironmentBetweenTheMarkersAsALoginAndInteractiveShell() async throws {
		// It prints what a profile might around the environment, and the flags it was given.
		let shell = try Shell(
			#"""
			echo "a profile's greeting"
			printf '__PI_LOGIN_ENVIRONMENT__'
			printf 'PATH=/opt/tools/bin:/usr/bin\0FLAGS=%s %s %s\0SHLVL=2\0PWD=/x\0\#
			OLDPWD=/y\0_=/usr/bin/env\0MULTI=a\nb\0' "$1" "$2" "$3"
			printf '__PI_LOGIN_ENVIRONMENT__'
			echo "a profile's goodbye"
			"""#)
		defer { shell.done() }
		let environment = await LoginEnvironment.read(shell: shell.path)
		#expect(environment == ["PATH": "/opt/tools/bin:/usr/bin", "FLAGS": "-l -i -c", "MULTI": "a\nb"])
	}

	@Test func theShellStartsWithoutWhatLaunchdGivesTheAppAsAnApp() {
		let own = LoginEnvironment.own([
			"HOME": "/Users/x", "XPC_SERVICE_NAME": "application.com.earendil.pi.dev", "XPC_FLAGS": "0x0",
			"__CFBundleIdentifier": "com.earendil.pi.dev", "__CF_USER_TEXT_ENCODING": "0x1F5:0:0",
		])
		#expect(own == ["HOME": "/Users/x", "__CF_USER_TEXT_ENCODING": "0x1F5:0:0"])
	}

	/// A shell that gives no environment the app can use.
	enum Broken: CaseIterable, CustomTestStringConvertible {
		case pastItsDeadline, noPath, oneMarker, exitsBeforeTheMarkers, noShell

		/// The stand-in shell's body; none: no shell at its path.
		var body: String? {
			switch self {
			case .pastItsDeadline: "while :; do /bin/sleep 0.05; done"
			case .noPath: "printf '__PI_LOGIN_ENVIRONMENT__HOME=/x\\0__PI_LOGIN_ENVIRONMENT__'"
			case .oneMarker: "printf '__PI_LOGIN_ENVIRONMENT__PATH=/x\\0'"
			case .exitsBeforeTheMarkers: "exit 1; printf '__PI_LOGIN_ENVIRONMENT__PATH=/x\\0__PI_LOGIN_ENVIRONMENT__'"
			case .noShell: nil
			}
		}

		/// The shell's deadline: short only where it is what fails, so no other case falls back by running late.
		var deadline: Duration { self == .pastItsDeadline ? .milliseconds(200) : LoginEnvironment.deadline }

		var testDescription: String {
			switch self {
			case .pastItsDeadline: "a shell past its deadline"
			case .noPath: "a shell without a PATH"
			case .oneMarker: "a shell that prints one marker"
			case .exitsBeforeTheMarkers: "a shell that exits before the markers"
			case .noShell: "no shell"
			}
		}
	}

	@Test(arguments: Broken.allCases)
	func `A shell that gives no environment gives the fallback`(_ broken: Broken) async throws {
		let shell = try Shell(broken.body ?? "")
		defer { shell.done() }
		if broken.body == nil { try FileManager.default.removeItem(atPath: shell.path) }
		let environment = await LoginEnvironment.read(shell: shell.path, within: broken.deadline)
		let own = LoginEnvironment.own(ProcessInfo.processInfo.environment)
		#expect(environment == LoginEnvironment.fallback(own, home: .homeDirectory))
	}

	@Test func theFallbackPutsTheUsualToolFoldersBeforeThePath() {
		let home = URL(filePath: "/Users/x", directoryHint: .isDirectory)
		#expect(
			LoginEnvironment.fallback(["PATH": "/usr/bin:/bin", "HOME": "/Users/x"], home: home)
				== ["PATH": "/opt/homebrew/bin:/usr/local/bin:/Users/x/.local/bin:/usr/bin:/bin", "HOME": "/Users/x"])
		#expect(
			LoginEnvironment.fallback([:], home: home)["PATH"]
				== "/opt/homebrew/bin:/usr/local/bin:/Users/x/.local/bin:/usr/bin:/bin:/usr/sbin:/sbin")
	}
}
