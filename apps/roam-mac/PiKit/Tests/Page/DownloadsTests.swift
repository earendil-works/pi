// The app's downloads (Downloads.swift), with WebKit's real downloads of a stand-in server on 127.0.0.1, started by a
// web view of their own (`startDownload`): a download comes first in the list and goes into the folder under the name
// WebKit suggests, finished with its size, quarantined, the system told its file; a name a file or a running download
// has gets the next number, as Finder numbers a second file; one the person stops, and one that fails, leave nothing of
// their file; with no Downloads folder a download fails. The list: Clear takes the downloads that ended out, never their
// files, and closes the list once empty; it opens in one window at a time, and not while it is empty. How the page's
// downloads reach the list is PiWindowModelTests'.

import Darwin
import Foundation
import Synchronization
import Testing
import WebKit

@testable import PiKit

@Suite(.timeLimit(.minutes(1)), .app) @MainActor struct DownloadsTests {
	/// A server answering `/<name>` with a file named `<name>` (`Content-Disposition: attachment`) of a few bytes;
	/// `/held/<name>` with the start of a longer one, the rest never sent; `/cut/<name>` with the start of one, then the
	/// connection closed.
	private final class FileServer: Sendable {
		let port: Int
		private let serving = Mutex(true)

		init() throws {
			let fd: Int32
			(fd, port) = try Loopback.listening()
			let isServing: @Sendable () -> Bool = { [self] in serving.withLock { $0 } }
			Loopback.accept(
				on: fd, while: isServing,
				serve: { head, client in
					let path = String(head.split(separator: " ").dropFirst().first ?? "")
					let parts = path.split(separator: "/").map(String.init)
					let name = parts.last ?? ""
					let body = Data("the file \(name)".utf8)
					let length = parts.first == "held" || parts.first == "cut" ? body.count + 100_000 : body.count
					let answer =
						"HTTP/1.1 200 OK\r\nContent-Type: application/octet-stream\r\n"
						+ "Content-Disposition: attachment; filename=\"\(name)\"\r\nContent-Length: \(length)\r\n"
						+ "Connection: close\r\n\r\n"
					Loopback.write(Data(answer.utf8) + body, to: client)
					switch parts.first {
					case "held":
						// The rest never comes: held until the client goes or the server stops.
						var byte: UInt8 = 0
						while isServing() {
							var entry = pollfd(fd: client, events: Int16(POLLIN), revents: 0)
							if poll(&entry, 1, 20) > 0, read(client, &byte, 1) <= 0 { return }
						}
					default:
						break
					}
				})
		}

		/// The address of `path` on it.
		func url(_ path: String) -> URL { URL(string: "http://127.0.0.1:\(port)\(path)")! }

		func close() { serving.withLock { $0 = false } }
	}

	/// A folder of the test's own for downloads, removed once `body` ended.
	private func inFolder(_ body: (URL) async throws -> Void) async throws {
		let folder = FileManager.default.temporaryDirectory.appending(path: "downloads-\(UUID().uuidString)")
		defer { try? FileManager.default.removeItem(at: folder) }
		try await body(folder)
	}

	/// The quarantine of the file at `url`, if it has one.
	private func quarantine(of url: URL) -> String? {
		let size = getxattr(url.path, "com.apple.quarantine", nil, 0, 0, 0)
		guard size > 0 else { return nil }
		var value = [UInt8](repeating: 0, count: size)
		getxattr(url.path, "com.apple.quarantine", &value, size, 0, 0)
		return String(decoding: value, as: UTF8.self)
	}

	@Test func `a download comes first and goes into the folder under its name, quarantined, the system told`()
		async throws
	{
		let server = try FileServer()
		defer { server.close() }
		try await inFolder { folder in
			var finished: [URL] = []
			let downloads = Downloads(folder: folder, finished: { finished.append($0) })
			let view = WKWebView(frame: .zero, configuration: WKWebViewConfiguration())
			await downloads.started(server.url("/report.txt"), in: view)
			await downloads.started(server.url("/Pi.dmg"), in: view)
			try await until("both finished") {
				downloads.items.allSatisfy { if case .finished = $0.state { true } else { false } }
			}
			#expect(downloads.items.map(\.name) == ["Pi.dmg", "report.txt"], "newest first")
			let report = folder.appending(path: "report.txt")
			#expect(try String(contentsOf: report, encoding: .utf8) == "the file report.txt")
			#expect(downloads.items.last?.file == report)
			#expect(downloads.items.last?.state == .finished(size: Int64("the file report.txt".utf8.count)))
			#expect(quarantine(of: report) != nil, "quarantined as downloaded")
			#expect(Set(finished) == [report, folder.appending(path: "Pi.dmg")], "the system told each file")
		}
	}

	@Test func `a name a file or a running download has gets the next number, and a stopped download leaves nothing`()
		async throws
	{
		let server = try FileServer()
		defer { server.close() }
		try await inFolder { folder in
			let downloads = Downloads(folder: folder, finished: { _ in })
			let view = WKWebView(frame: .zero, configuration: WKWebViewConfiguration())
			await downloads.started(server.url("/held/big.bin"), in: view)
			let running = try #require(downloads.items.first)
			try await until("it runs, its file written") {
				if case .running(let received, _) = running.state, received > 0 { true } else { false }
			}
			await downloads.started(server.url("/big.bin"), in: view)
			try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
			try Data("mine".utf8).write(to: folder.appending(path: "report.txt"))
			await downloads.started(server.url("/report.txt"), in: view)
			try await until("the two others finished") {
				downloads.items.dropLast().allSatisfy { if case .finished = $0.state { true } else { false } }
			}
			#expect(downloads.items.map(\.name) == ["report 2.txt", "big 2.bin", "big.bin"])
			#expect(try String(contentsOf: folder.appending(path: "report.txt"), encoding: .utf8) == "mine")
			running.stop()
			#expect(running.state == .stopped)
			let file = try #require(running.file)
			try await until("its file removed") { !FileManager.default.fileExists(atPath: file.path) }
		}
	}

	@Test func `a download that fails leaves nothing of its file, and with no Downloads folder one fails`() async throws
	{
		let server = try FileServer()
		defer { server.close() }
		try await inFolder { folder in
			let downloads = Downloads(folder: folder, finished: { _ in Issue.record("finished") })
			let view = WKWebView(frame: .zero, configuration: WKWebViewConfiguration())
			await downloads.started(server.url("/cut/broken.bin"), in: view)
			let cut = try #require(downloads.items.first)
			try await until("it failed") { cut.state == .failed }
			let file = try #require(cut.file)
			#expect(!FileManager.default.fileExists(atPath: file.path))
			let nowhere = Downloads(folder: nil, finished: { _ in Issue.record("finished") })
			await nowhere.started(server.url("/report.txt"), in: view)
			let lost = try #require(nowhere.items.first)
			try await until("it failed") { lost.state == .failed }
			#expect(lost.file == nil)
		}
	}

	@Test func `Clear takes the downloads that ended out, never their files, and closes the list once empty`()
		async throws
	{
		let server = try FileServer()
		defer { server.close() }
		try await inFolder { folder in
			let downloads = Downloads(folder: folder, finished: { _ in })
			let view = WKWebView(frame: .zero, configuration: WKWebViewConfiguration())
			#expect(!downloads.canClear)
			await downloads.started(server.url("/held/big.bin"), in: view)
			await downloads.started(server.url("/report.txt"), in: view)
			let running = try #require(downloads.items.last)
			try await until("the report finished, the other runs") {
				guard case .finished = downloads.items[0].state, case .running = running.state else { return false }
				return true
			}
			let window = UUID()
			downloads.toggle(in: window)
			#expect(downloads.canClear)
			downloads.clear()
			#expect(downloads.items.map(\.name) == ["big.bin"], "the one running stays")
			#expect(downloads.shownIn == window, "open while it holds a download")
			#expect(FileManager.default.fileExists(atPath: folder.appending(path: "report.txt").path))
			running.stop()
			downloads.clear()
			#expect(downloads.items.isEmpty)
			#expect(downloads.shownIn == nil, "closed once empty")
		}
	}

	@Test func `the list opens in one window at a time, and not while it is empty`() async throws {
		let server = try FileServer()
		defer { server.close() }
		try await inFolder { folder in
			let downloads = Downloads(folder: folder, finished: { _ in })
			let (first, second) = (UUID(), UUID())
			downloads.toggle(in: first)
			#expect(downloads.shownIn == nil, "empty: nothing to open")
			let view = WKWebView(frame: .zero, configuration: WKWebViewConfiguration())
			await downloads.started(server.url("/report.txt"), in: view)
			downloads.toggle(in: first)
			#expect(downloads.shownIn == first && downloads[shownIn: first] && !downloads[shownIn: second])
			downloads.toggle(in: second)
			#expect(downloads.shownIn == second, "one window at a time")
			downloads[shownIn: first] = false
			#expect(downloads.shownIn == second, "closing it in another window leaves it open")
			downloads[shownIn: second] = false
			#expect(downloads.shownIn == nil)
			downloads[shownIn: first] = true
			downloads.toggle(in: first)
			#expect(downloads.shownIn == nil, "toggled closed")
		}
	}

	@Test func `a name taken gets the next number before its extension, as Finder numbers a second file`() {
		let folder = URL(filePath: "/Users/ann/Downloads", directoryHint: .isDirectory)
		/// The name a download suggesting `suggested` gets while `taken` names are in the folder.
		func name(_ suggested: String, taken: Set<String> = []) -> String {
			Downloads.destination(for: suggested, in: folder) { taken.contains($0) }.lastPathComponent
		}
		#expect(Downloads.destination(for: "a.txt", in: folder) { _ in false } == folder.appending(path: "a.txt"))
		#expect(name("a.txt", taken: ["a.txt"]) == "a 2.txt")
		#expect(name("a.txt", taken: ["a.txt", "a 2.txt"]) == "a 3.txt")
		#expect(name("a.tar.gz", taken: ["a.tar.gz"]) == "a 2.tar.gz")
		#expect(name("Pi-2026.12.10.dmg", taken: ["Pi-2026.12.10.dmg"]) == "Pi-2026.12.10 2.dmg")
		#expect(name(".env", taken: [".env"]) == ".env 2")
		#expect(name("README", taken: ["README"]) == "README 2")
	}
}
