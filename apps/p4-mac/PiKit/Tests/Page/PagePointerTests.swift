// The pointer as the page hears of it (PagePointer.swift): a point is free only when it is the point given last and
// the page answered that very pointer, by its number, with no control there; a point not answered yet, a control, and
// an answer to another pointer (one on its way while the pointer left and came back) are not, and such an answer
// leaves the current one as it is; a point is given once while it does not change, and again with a new number when
// asked to, `nil` too.

import CoreGraphics
import Testing

@testable import PiKit

@Suite @MainActor struct PagePointerTests {
	let point = CGPoint(x: 300.5, y: 10.25)

	/// A pointer whose sends are recorded in `sent`, numbered from 1.
	private func pointer() -> (PagePointer, () -> [CGPoint?]) {
		var sent: [CGPoint?] = []
		let pointer = PagePointer { point in
			sent.append(point)
			return sent.count
		}
		return (pointer, { sent })
	}

	@Test func aPointIsFreeOnlyOnceThePageAnsweredItsPointerWithNoControl() {
		let (pointer, _) = pointer()
		pointer.give(point)
		#expect(!pointer.isFree(at: point), "not answered yet")
		pointer.take(PointerAnswer(ask: 1, control: CGRect(x: 290, y: 4, width: 40, height: 24)))
		#expect(!pointer.isFree(at: point), "a control")
		pointer.take(PointerAnswer(ask: 1, control: nil))
		#expect(pointer.isFree(at: point))
		#expect(!pointer.isFree(at: CGPoint(x: 300, y: 10.25)), "another point, even a fraction away")
	}

	@Test func aPointTheyComeBackToIsThePagesUntilItAnswersThisVisit() {
		// Opus and Astra, review rounds 4 and 5: a button may have come there meanwhile; the first visit's answer may
		// come late.
		let (pointer, sent) = pointer()
		pointer.give(point)
		pointer.take(PointerAnswer(ask: 1, control: nil))
		pointer.give(nil)
		pointer.give(point)
		#expect(sent() == [point, nil, point])
		#expect(!pointer.isFree(at: point))
		pointer.take(PointerAnswer(ask: 1, control: nil))
		#expect(!pointer.isFree(at: point), "the first visit's answer, late")
		pointer.take(PointerAnswer(ask: 3, control: nil))
		#expect(pointer.isFree(at: point))
	}

	@Test func anAnswerToAnotherPointerLeavesTheCurrentAnswerAsItIs() {
		// Opus and Astra, review round 6.
		let (pointer, _) = pointer()
		pointer.give(point)
		pointer.give(nil)
		pointer.give(point)
		pointer.take(PointerAnswer(ask: 3, control: nil))
		pointer.take(PointerAnswer(ask: 1, control: CGRect(x: 290, y: 4, width: 40, height: 24)))
		#expect(pointer.isFree(at: point))
		#expect(pointer.answer == PointerAnswer(ask: 3, control: nil))
	}

	@Test func aPointIsGivenOnceWhileItStaysAndAgainWithANewNumberWhenAsked() {
		// Opus and Astra, review round 5: a new bridge, or a new document, has not heard of it.
		let (pointer, sent) = pointer()
		pointer.give(point)
		pointer.give(point)
		pointer.take(PointerAnswer(ask: 1, control: nil))
		pointer.giveAgain(point)
		#expect(!pointer.isFree(at: point), "the answer before was the page's before")
		pointer.giveAgain(nil)
		pointer.giveAgain(nil)
		#expect(sent() == [point, point, nil, nil])
	}
}
