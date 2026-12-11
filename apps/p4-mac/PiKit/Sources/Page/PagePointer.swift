// The pointer in the titlebar area as the page hears of it, and the page's answers about it (the bridge's `pointer`,
// owner 2026-12-01): which point the app gave the page last, with which number, and whether the page answered that very
// pointer with no control at its point, the one thing that lets the window drag there (TitlebarDrag.swift).
//
// Every pointer given gets a new number from the bridge (`HostBridge.pointer`), the page answers with the number it
// answers, and only an answer to the pointer given last counts (another is dropped as it comes): an answer that was on
// its way while the pointer left and came back to the same point is for a visit that ended, one to a document or a
// bridge before is for a page that is gone (the page is given the pointer again after each `hello` the app sends and at
// each `bye`, `giveAgain`). A point given and not answered yet counts as a control. The window model also takes only
// the current document's answers, by the values' number they carry: a pointer sent just before a commit may reach the
// next document, which would answer a number still current.

import CoreGraphics

/// The page's answer about the pointer: at the point of the pointer numbered `ask`, the control whose box is `control`,
/// or none.
struct PointerAnswer: Equatable {
	var ask: Int
	var control: CGRect?
}

@MainActor
final class PagePointer {
	/// Gives the page a point (`nil`: the pointer left the area) and returns the number it gave it.
	private let send: (CGPoint?) -> Int
	/// The point given last; `nil` while the pointer is not in the area.
	private var given: CGPoint?
	/// The number the point given last went out with; none before the first.
	private(set) var asked: Int?
	/// The page's answer to the pointer given last, once it came.
	private(set) var answer: PointerAnswer?

	/// The page's view of the pointer, given to it through `send`.
	init(send: @escaping (CGPoint?) -> Int) {
		self.send = send
	}

	/// Gives the page `point` (in the area, or `nil`) when it is not the point given last.
	func give(_ point: CGPoint?) {
		if point != given { giveAgain(point) }
	}

	/// Gives the page `point` with a new number, also when it did not move: after a `hello` the page answers anew, and
	/// a bridge that ended answers no more.
	///
	/// An answer before it counts no more.
	func giveAgain(_ point: CGPoint?) {
		given = point
		answer = nil
		asked = send(point)
	}

	/// Takes the page's answer if it is to the pointer given last; one to another pointer, come late, changes nothing.
	func take(_ answer: PointerAnswer) {
		guard answer.ask == asked else { return }
		self.answer = answer
	}

	/// Whether `point` is free to drag the window from: the point given last, whose pointer the page answered with no
	/// control there.
	func isFree(at point: CGPoint) -> Bool {
		guard point == given, let answer else { return false }
		return answer.control == nil
	}
}
