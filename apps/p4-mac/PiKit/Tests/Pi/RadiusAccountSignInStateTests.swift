// The menu bar item's Radius account table (RadiusAccountSignInState.swift): the status is read when asked, one read at
// a time; the account is what the last answer of a read or a sign-out said (unknown before any, unavailable with no
// answer); a confirmed sign-out signs out.

import Foundation
import Testing

@testable import PiKit

@Suite struct RadiusAccountSignInStateTests {
	private static let signedIn = RadiusAccountAnswer.state(.signedIn(organization: "Earendil"))
	private static let signedOut = RadiusAccountAnswer.state(.signedOut)

	/// A table that took `events`, with the effects of the last.
	private static func taking(_ events: [RadiusAccountSignInMachine.Event]) -> (
		RadiusAccountSignInMachine, [RadiusAccountSignInMachine.Effect]
	) {
		var machine = RadiusAccountSignInMachine()
		var effects: [RadiusAccountSignInMachine.Effect] = []
		for event in events { effects = machine.take(event) }
		return (machine, effects)
	}

	@Test func theStatusIsReadWhenAskedOneReadAtATime() {
		var (machine, effects) = Self.taking([.statusAsked])
		#expect(effects == [.read])
		#expect(machine.take(.statusAsked) == [], "one read at a time")
		#expect(machine.take(.read(Self.signedOut)) == [])
		#expect(machine.take(.statusAsked) == [.read])
	}

	@Test func theAccountIsWhatTheLastAnswerSaid() {
		let cases: [(RadiusAccountAnswer, RadiusAccountSignInMachine.Account)] = [
			(Self.signedIn, .signedIn(organization: "Earendil")), (Self.signedOut, .signedOut), (.failed, .unavailable),
		]
		#expect(RadiusAccountSignInMachine().account == .unknown)
		for (answer, account) in cases {
			#expect(Self.taking([.statusAsked, .read(answer)]).0.account == account, "\(answer)")
			#expect(Self.taking([.signOutConfirmed, .logoutAnswered(answer)]).0.account == account, "\(answer)")
		}
	}

	@Test func aConfirmedSignOutSignsOut() {
		var (machine, effects) = Self.taking([.statusAsked, .read(Self.signedIn), .signOutConfirmed])
		#expect(effects == [.logout])
		effects = machine.take(.logoutAnswered(Self.signedOut))
		#expect(machine.account == .signedOut)
		#expect(effects == [])
	}
}
