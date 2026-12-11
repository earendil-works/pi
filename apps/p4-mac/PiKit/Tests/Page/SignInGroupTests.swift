// The windows of one Pi signing in at the same time (SignInGroup.swift): their turns run one at a time, in order; a
// window that joins while another signs in finds what a turn kept, also after that window left; a turn still running
// keeps the group after its last window left (Astra, review round 40), and it ends with that turn; once no window signs
// in and no turn runs, a window that joins starts a new group, with nothing kept; groups of other Pis are apart.

import Foundation
import Testing

@testable import PiKit

@Suite(.timeLimit(.minutes(1))) @MainActor struct SignInGroupTests {
	private let pi = UUID()
	private let origin = URL(string: "http://127.0.0.1:8789")!

	@Test func turnsRunOneAtATimeInOrder() async {
		let group = SignInGroup.join(pi)
		defer { group.leave() }
		let (gate, open) = AsyncStream.makeStream(of: Void.self)
		let (started, start) = AsyncStream.makeStream(of: Void.self)
		var ran: [String] = []
		let first = group.turn {
			ran.append("first starts")
			start.yield()
			for await _ in gate { break }
			ran.append("first ends")
		}
		let second = group.turn { ran.append("second") }
		// The first turn runs (Astra, review round 41: yields proved nothing).
		for await _ in started { break }
		#expect(ran == ["first starts"], "the second waits")
		open.yield()
		await first.value
		await second.value
		#expect(ran == ["first starts", "first ends", "second"])
	}

	@Test func aWindowJoiningWhileAnotherSignsInFindsWhatATurnKeptAlsoAfterThatOneLeft() async {
		let first = SignInGroup.join(pi)
		let second = SignInGroup.join(pi)
		#expect(first === second)
		await first.turn { first.kept = (self.origin, "token") }.value
		first.leave()
		let found = await second.turn { second.kept?.token }.value
		#expect(found == "token")
		second.leave()
	}

	@Test func aTurnStillRunningKeepsTheGroupAfterItsLastWindowLeft() async {
		let group = SignInGroup.join(pi)
		let (gate, open) = AsyncStream.makeStream(of: Void.self)
		let posting = group.turn {
			for await _ in gate { break }
			group.kept = (self.origin, "token")
		}
		group.leave()
		let next = SignInGroup.join(pi)
		#expect(next === group, "the post under way keeps it")
		let found = next.turn { next.kept?.token }
		open.yield()
		await posting.value
		#expect(await found.value == "token", "the next turn waits for the post and finds its sign-in")
		next.leave()
	}

	@Test func theGroupEndsWhenItsLastTurnEndsAfterItsLastWindowLeft() async {
		// Astra, review round 41.
		let group = SignInGroup.join(pi)
		let (gate, open) = AsyncStream.makeStream(of: Void.self)
		let posting = group.turn {
			for await _ in gate { break }
			group.kept = (self.origin, "token")
		}
		group.leave()
		open.yield()
		await posting.value
		let next = SignInGroup.join(pi)
		defer { next.leave() }
		#expect(next !== group && next.kept == nil)
	}

	@Test func onceNoWindowSignsInAndNoTurnRunsAWindowStartsANewGroup() async {
		let group = SignInGroup.join(pi)
		await group.turn { group.kept = (self.origin, "token") }.value
		group.leave()
		let next = SignInGroup.join(pi)
		defer { next.leave() }
		#expect(next !== group)
		#expect(next.kept == nil, "no sign-in outlives the windows")
		let other = SignInGroup.join(UUID())
		defer { other.leave() }
		#expect(other !== next, "another Pi's")
	}
}
