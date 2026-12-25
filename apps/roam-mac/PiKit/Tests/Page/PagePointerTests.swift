// The pointer as the page hears of it (PagePointer.swift): a point is free only when it is the point given last and
// the page answered that very pointer, by its number, with no control there; a point not answered yet, a control, and
// an answer to another pointer (one on its way while the pointer left and came back) are not, and such an answer
// leaves the current one as it is; a point is given once while it does not change, and again with a new number when
// asked to, `nil` too; each point given takes the next number.

import CoreGraphics
import Testing

@testable import PiKit

@Suite struct PagePointerTests {
	let point = CGPoint(x: 300.5, y: 10.25)

	/// A pointer whose points given are recorded in `sent` (it numbers them from 1).
	private func pointer() -> (PagePointer, () -> [CGPoint?]) {
		var sent: [CGPoint?] = []
		let pointer = PagePointer { point, _ in sent.append(point) }
		return (pointer, { sent })
	}

	@Test func `each point given takes the next number, never starting again`() {
		var asks: [Int] = []
		let pointer = PagePointer { _, ask in asks.append(ask) }
		pointer.give(point)
		pointer.give(point)
		pointer.give(nil)
		pointer.giveAgain(nil)
		pointer.give(point)
		#expect(asks == [1, 2, 3, 4])
		#expect(pointer.lastAsk == 4)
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

	@Test func aStaleFreeAnswerCountsAsNoAnswerUntilThePageAnswersAgain() {
		// A control may have come to the point since the answer: a press there must not be lost to a drag
		// until the page answers this pointer again.
		let (pointer, _) = pointer()
		pointer.give(point)
		pointer.take(PointerAnswer(ask: 1, control: nil))
		#expect(pointer.isFree(at: point), "fresh")
		pointer.answeredAt = Date(timeIntervalSinceNow: -1)
		#expect(!pointer.isFree(at: point), "stale")
		pointer.take(PointerAnswer(ask: 1, control: nil))
		#expect(pointer.isFree(at: point), "answered again")
	}

	@Test func aPointTheyComeBackToIsThePagesUntilItAnswersThisVisit() {
		// A button may have come there meanwhile; the first visit's answer may come late.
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
		let (pointer, _) = pointer()
		pointer.give(point)
		pointer.give(nil)
		pointer.give(point)
		pointer.take(PointerAnswer(ask: 3, control: nil))
		pointer.take(PointerAnswer(ask: 1, control: CGRect(x: 290, y: 4, width: 40, height: 24)))
		#expect(pointer.isFree(at: point))
	}

	@Test func aPointIsGivenOnceWhileItStaysAndAgainWithANewNumberWhenAsked() {
		// A new bridge, or a new document, has not heard of it.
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
