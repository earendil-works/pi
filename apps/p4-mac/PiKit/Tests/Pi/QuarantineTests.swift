// Taking the quarantine off (Quarantine.swift), on files the test makes and marks as downloaded in a temporary folder.

import Darwin
import Foundation
import Testing

@testable import PiKit

@Suite final class QuarantineTests {
	/// A temporary folder for a test's files.
	private let folder = FileManager.default.temporaryDirectory.appending(path: "quarantine-\(UUID().uuidString)")
		.resolvingSymlinksInPath()

	init() throws {
		try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
	}

	// Also what a test left read-only or immutable.
	deinit {
		for name in (try? FileManager.default.contentsOfDirectory(atPath: folder.path(percentEncoded: false))) ?? [] {
			lchflags(path(name), 0)
			chmod(path(name), 0o755)
		}
		try? FileManager.default.removeItem(at: folder)
	}

	/// The path of `name` in the folder.
	private func path(_ name: String) -> String {
		folder.appending(path: name).path(percentEncoded: false)
	}

	/// The permission bits of `path`.
	private func mode(_ path: String) throws -> mode_t {
		var status = stat()
		try #require(lstat(path, &status) == 0)
		return status.st_mode & 0o7777
	}

	/// What carries the quarantine: a file or a folder, with its mode.
	enum Item: CaseIterable {
		case file, readOnlyFile, folder, readOnlyFolder

		var isFolder: Bool { self == .folder || self == .readOnlyFolder }

		var mode: mode_t {
			switch self {
			case .file: 0o644
			case .readOnlyFile: 0o444
			case .folder: 0o755
			case .readOnlyFolder: 0o555
			}
		}
	}

	@Test(arguments: Item.allCases)
	func `A file or folder loses its quarantine and keeps its mode`(_ item: Item) throws {
		let path = path("item")
		if item.isFolder {
			try #require(mkdir(path, 0o755) == 0)
		} else {
			try Data("item".utf8).write(to: URL(filePath: path))
		}
		try #require(quarantine(path))
		try #require(chmod(path, item.mode) == 0)
		try Quarantine.remove(at: path)
		#expect(!isQuarantined(path))
		#expect(try mode(path) == item.mode)
	}

	@Test func `A file without a quarantine is left as it is`() throws {
		let path = path("file")
		try Data("file".utf8).write(to: URL(filePath: path))
		try #require(chmod(path, 0o644) == 0)
		try Quarantine.remove(at: path)
		#expect(!isQuarantined(path))
		#expect(try mode(path) == 0o644)
	}

	@Test func `A link keeps its own quarantine and its target's`() throws {
		let target = path("target")
		let link = path("link")
		try Data("target".utf8).write(to: URL(filePath: target))
		try FileManager.default.createSymbolicLink(atPath: link, withDestinationPath: target)
		try #require(quarantine(target))
		try #require(quarantine(link))
		try Quarantine.remove(at: link)
		#expect(isQuarantined(link))
		#expect(isQuarantined(target), "the link is not followed")
	}

	@Test func `An immutable file keeps its quarantine and its mode, and says why`() throws {
		let path = path("locked")
		try Data("locked".utf8).write(to: URL(filePath: path))
		try #require(quarantine(path))
		try #require(chmod(path, 0o644) == 0)
		try #require(chflags(path, UInt32(UF_IMMUTABLE)) == 0)
		#expect(throws: Quarantine.Kept(code: EPERM)) { try Quarantine.remove(at: path) }
		#expect(isQuarantined(path))
		#expect(try mode(path) == 0o644)
	}

	@Test func `A file whose ACL denies writing its attributes keeps its quarantine and its mode`() async throws {
		let path = path("denied")
		try Data("denied".utf8).write(to: URL(filePath: path))
		try #require(quarantine(path))
		try #require(chmod(path, 0o444) == 0)
		// The first removal fails for the missing write bit; the second, once it is writable, for the ACL.
		let denied = try await ChildProcess.run(
			URL(filePath: "/bin/chmod"), ["+a", "everyone deny writeextattr", path], deadline: .seconds(30))
		try #require(denied.end == .exited(0), "the ACL set: \(denied.lastErrorLine ?? "")")
		#expect(throws: Quarantine.Kept(code: EACCES)) { try Quarantine.remove(at: path) }
		#expect(isQuarantined(path))
		#expect(try mode(path) == 0o444)
	}

	@Test func `A file that is not there throws its error`() throws {
		let error = #expect(throws: Quarantine.Kept.self) { try Quarantine.remove(at: path("missing")) }
		#expect(error == Quarantine.Kept(code: ENOENT))
		#expect(error?.reason == "No such file or directory")
	}
}
