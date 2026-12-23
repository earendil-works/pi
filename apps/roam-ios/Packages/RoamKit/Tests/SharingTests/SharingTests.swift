import Foundation
import Testing

@testable import Sharing

// Serialized because the tests share the list of Pis in the app group.
@Suite(.serialized) struct SharingTests {
	private func pending(_ pi: SharedPi) -> [PendingShare] { ShareInbox.pending().filter { $0.address == pi.address } }

	@Test func aShareDoesNotFollowAServerIntoAnotherAccount() async throws {
		let server = UUID()
		let pi = SharedPi(id: server.uuidString, name: "Studio", account: (server, "org", "ann"))
		let other = SharedPi(id: pi.id, name: pi.name, account: (server, "org", "bob"))
		SharedPis.save([pi], selected: pi.id)
		defer {
			for share in pending(pi) { share.remove() }
			SharedPis.save([], selected: nil)
		}
		try await ShareInbox.add(pi: #require(SharedPis.load().first), text: "Private draft", files: [])
		SharedPis.save([], selected: nil)
		SharedPis.save([other], selected: other.id)
		let destination = try #require(SharedPis.load().first)
		#expect(pending(destination).isEmpty)
		#expect(pending(pi).count == 1)
	}

	@Test func aShareDoesNotFollowALinkedPiIntoAnotherSignIn() async throws {
		let id = UUID().uuidString
		let ann = SharedPi(id: id, name: "Studio")
		let bob = SharedPi(id: id, name: "Studio", signIn: UUID())
		defer { for share in pending(ann) { share.remove() } }
		try await ShareInbox.add(pi: ann, text: "Private draft", files: [])
		#expect(pending(bob).isEmpty)
		#expect(pending(SharedPi(id: id, name: "Studio", signIn: UUID())).isEmpty)
		#expect(pending(SharedPi(id: id, name: "Renamed")).count == 1)
	}

	@Test func theAppsNoteGoesWithTheShare() async throws {
		let pi = SharedPi(id: UUID().uuidString, name: "Studio")
		let id = try await ShareInbox.add(pi: pi, text: "Look", files: [])
		#expect(!ShareInbox.isTaken(id))
		let share = try #require(pending(pi).first)
		share.take()
		#expect(ShareInbox.isTaken(id))
		#expect(pending(pi).map(\.id) == [id], "it still waits")
		share.remove()
		#expect(ShareInbox.isTaken(id), "a composer had it before the extension looked")
		#expect(!FileManager.default.fileExists(atPath: share.folder.path))
	}

	@Test func onlyTheVeryLinkNamesAShare() throws {
		let id = UUID()
		let link = try #require(ShareInbox.link(to: id, scheme: "pi"))
		#expect(link.absoluteString == "pi://share/\(id.uuidString)")
		#expect(ShareInbox.share(in: link, scheme: "pi") == id)
		for other in [
			"pi://share", "pi://share/", "pi://share/x", "pi://open/\(id)", "other://share/\(id)", "pi://share/\(id)/",
			"pi://share/x/\(id)", "pi://share/\(id)?a=1", "pi://share/\(id)#a", "pi://me@share/\(id)",
			"pi://share:1/\(id)",
		] {
			#expect(ShareInbox.share(in: try #require(URL(string: other)), scheme: "pi") == nil, "\(other)")
		}
	}

	@Test func aNoteAndTextMustFitTogetherInTheComposer() async throws {
		let pi = SharedPi(id: UUID().uuidString, name: "Studio")
		defer { for share in pending(pi) { share.remove() } }
		let text = String(repeating: "e\u{301}", count: 50_000)
		try await ShareInbox.add(pi: pi, text: text, files: [])
		await #expect(throws: (any Error).self) {
			try await ShareInbox.add(pi: pi, text: "Look\n\n" + text, files: [])
		}
		#expect(pending(pi).count == 1)
	}

	@Test func aShareWaitsUntilRemoved() async throws {
		let pi = SharedPi(id: UUID().uuidString, name: "Studio")
		try await ShareInbox.add(
			pi: pi, text: "Look", files: [(.init(name: "a.txt", type: "text/plain"), Data("hello".utf8))])
		let share = try #require(pending(pi).first)
		#expect(share.text == "Look")
		#expect(share.files.map(\.name) == ["a.txt"])
		#expect(try await share.contents() == [Data("hello".utf8).base64EncodedString()])
		share.remove()
		#expect(pending(pi).isEmpty)
	}

	@Test func theOldestShareComesFirst() async throws {
		let pi = SharedPi(id: UUID().uuidString, name: "Studio")
		defer { for share in pending(pi) { share.remove() } }
		for text in ["first", "second", "third"] { try await ShareInbox.add(pi: pi, text: text, files: []) }
		#expect(pending(pi).map(\.text) == ["first", "second", "third"])
	}

	@Test func aFileThatCannotBeReadFailsTheWholeShare() async throws {
		let pi = SharedPi(id: UUID().uuidString, name: "Studio")
		try await ShareInbox.add(
			pi: pi, text: nil,
			files: ["a.txt", "b.txt"].map { (.init(name: $0, type: "text/plain"), Data($0.utf8)) })
		let share = try #require(pending(pi).first)
		defer {
			share.removeCopies()
			share.remove()
		}
		try FileManager.default.removeItem(at: share.folder.appending(path: "1"))
		let failure = await #expect(throws: PendingShare.Unreadable.self) { try await share.contents() }
		#expect(failure?.name == "b.txt")
		let copies = await share.copies()
		#expect(copies.map(\.lastPathComponent) == ["a.txt"])
		#expect(try copies.map { try String(contentsOf: $0, encoding: .utf8) } == ["a.txt"])
	}
}
