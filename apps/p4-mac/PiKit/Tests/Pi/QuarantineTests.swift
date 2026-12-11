// Taking the quarantine off (Quarantine.swift): a file or folder loses it and keeps its mode, also without its owner's
// write bit; one without a quarantine is left as it is; a link keeps its own and its target's; a file that cannot lose
// it throws the system's error and keeps its mode: one that is immutable (its mode cannot change), one whose ACL denies
// writing its attributes (the removal fails also once it is writable), and one that is not there.

import Darwin
import Foundation
import Testing

@testable import PiKit

@Suite struct QuarantineTests {
	/// A temporary folder for a test's files, removed by `done`, also what a test left read-only or immutable.
	private struct Folder {
		let url = FileManager.default.temporaryDirectory.appending(path: "quarantine-\(UUID().uuidString)")
			.resolvingSymlinksInPath()

		init() throws {
			try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
		}

		/// The path of `name` in the folder.
		func path(_ name: String) -> String {
			url.appending(path: name).path(percentEncoded: false)
		}

		func done() {
			for name in (try? FileManager.default.contentsOfDirectory(atPath: url.path(percentEncoded: false))) ?? [] {
				lchflags(path(name), 0)
				chmod(path(name), 0o755)
			}
			try? FileManager.default.removeItem(at: url)
		}
	}

	/// Marks `path` (the link itself, for a link) as downloaded, as Safari does.
	private func quarantine(_ path: String) -> Bool {
		setxattr(path, "com.apple.quarantine", Self.value, Self.value.utf8.count, 0, XATTR_NOFOLLOW) == 0
	}

	private static let value = "0083;00000000;Safari;"

	/// Whether `path` (the link itself, for a link) carries a quarantine.
	private func quarantined(_ path: String) -> Bool {
		getxattr(path, "com.apple.quarantine", nil, 0, 0, XATTR_NOFOLLOW) >= 0
	}

	/// The permission bits of `path`.
	private func mode(_ path: String) throws -> mode_t {
		var status = stat()
		try #require(lstat(path, &status) == 0)
		return status.st_mode & 0o7777
	}

	/// What carries the quarantine: a file or a folder, with its mode.
	enum Item: CaseIterable, CustomTestStringConvertible {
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

		var testDescription: String {
			switch self {
			case .file: "a file"
			case .readOnlyFile: "a file without its write bit"
			case .folder: "a folder"
			case .readOnlyFolder: "a folder without its write bit"
			}
		}
	}

	@Test(arguments: Item.allCases)
	func `A file or folder loses its quarantine and keeps its mode`(_ item: Item) throws {
		let folder = try Folder()
		defer { folder.done() }
		let path = folder.path("item")
		if item.isFolder {
			try #require(mkdir(path, 0o755) == 0)
		} else {
			try Data("item".utf8).write(to: URL(filePath: path))
		}
		try #require(quarantine(path))
		try #require(chmod(path, item.mode) == 0)
		try Quarantine.remove(at: path)
		#expect(!quarantined(path))
		#expect(try mode(path) == item.mode)
	}

	@Test func `A file without a quarantine is left as it is`() throws {
		let folder = try Folder()
		defer { folder.done() }
		let path = folder.path("file")
		try Data("file".utf8).write(to: URL(filePath: path))
		try #require(chmod(path, 0o644) == 0)
		try Quarantine.remove(at: path)
		#expect(!quarantined(path))
		#expect(try mode(path) == 0o644)
	}

	@Test func `A link keeps its own quarantine and its target's`() throws {
		let folder = try Folder()
		defer { folder.done() }
		let target = folder.path("target")
		let link = folder.path("link")
		try Data("target".utf8).write(to: URL(filePath: target))
		try FileManager.default.createSymbolicLink(atPath: link, withDestinationPath: target)
		try #require(quarantine(target))
		try #require(quarantine(link))
		try Quarantine.remove(at: link)
		#expect(quarantined(link))
		#expect(quarantined(target), "the link is not followed")
	}

	@Test func `An immutable file keeps its quarantine and its mode, and says why`() throws {
		let folder = try Folder()
		defer { folder.done() }
		let path = folder.path("locked")
		try Data("locked".utf8).write(to: URL(filePath: path))
		try #require(quarantine(path))
		try #require(chmod(path, 0o644) == 0)
		try #require(chflags(path, UInt32(UF_IMMUTABLE)) == 0)
		#expect(throws: Quarantine.Kept(code: EPERM)) { try Quarantine.remove(at: path) }
		#expect(quarantined(path))
		#expect(try mode(path) == 0o644)
	}

	@Test func `A file whose ACL denies writing its attributes keeps its quarantine and its mode`() async throws {
		let folder = try Folder()
		defer { folder.done() }
		let path = folder.path("denied")
		try Data("denied".utf8).write(to: URL(filePath: path))
		try #require(quarantine(path))
		try #require(chmod(path, 0o444) == 0)
		// The first removal fails for the missing write bit; the second, once it is writable, for the ACL.
		let denied = try await ChildProcess.run(
			URL(filePath: "/bin/chmod"), ["+a", "everyone deny writeextattr", path], deadline: .seconds(30))
		try #require(denied.end == .exited(0), "the ACL set: \(denied.lastErrorLine ?? "")")
		#expect(throws: Quarantine.Kept(code: EACCES)) { try Quarantine.remove(at: path) }
		#expect(quarantined(path))
		#expect(try mode(path) == 0o444)
	}

	@Test func `A file that is not there throws its error`() throws {
		let folder = try Folder()
		defer { folder.done() }
		let error = #expect(throws: Quarantine.Kept.self) { try Quarantine.remove(at: folder.path("missing")) }
		#expect(error == Quarantine.Kept(code: ENOENT))
		#expect(error?.reason == "No such file or directory")
	}
}
