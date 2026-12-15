// The app's messages to the page (BridgeOutbox.swift), over a stand-in page that runs their scripts when the test
// says, and the bridge's part of the window's table's effects.

import CoreGraphics
import Foundation
import Testing

@testable import PiKit

@Suite(.timeLimit(.minutes(1))) @MainActor struct BridgeOutboxTests {
	let origin = Origin(scheme: "http", host: "127.0.0.1", port: 8789)!

	/// An outbox to `page` on the Pi's origin, with the window's first values.
	private func connected(to page: StandInPage) -> BridgeOutbox {
		let outbox = BridgeOutbox()
		outbox.page = page
		outbox.origin = origin
		outbox.update(SafeAreas())
		return outbox
	}

	/// The window's values changed to a top inset of `top`.
	private func values(top: CGFloat) -> SafeAreas {
		var values = SafeAreas()
		values.insets.top = top
		return values
	}

	@Test func `the first values wait for the hello, and each change and hello take the next number`() {
		let outbox = BridgeOutbox()
		#expect(outbox.sendHello() == nil, "no values yet")
		outbox.update(SafeAreas())
		#expect(outbox.sequence == 0, "the first values: no document has heard of any")
		#expect(outbox.sendHello() == 1)
		outbox.update(values(top: 52))
		#expect(outbox.sequence == 2)
		#expect(outbox.sendHello() == 3)
		outbox.isSpeaking = false
		#expect(outbox.sendHello() == nil, "silent")
	}

	@Test func `the messages go out one after the other in order, a failed one holding up none`() async throws {
		let page = StandInPage()
		page.holds = true
		defer { page.release() }
		let outbox = connected(to: page)
		_ = outbox.sendHello()
		outbox.update(values(top: 52))
		outbox.sendPointer(at: CGPoint(x: 10, y: 8), ask: 1)
		try await until("the hello runs") { page.runs == ["hello 1"] }
		page.failRun()
		try await until("the values run") { page.runs == ["hello 1", "values 2"] }
		page.finishRun()
		try await until("the pointer runs") { page.runs == ["hello 1", "values 2", "pointer 1"] }
		page.finishRun()
		#expect(page.origins == [origin, origin, origin])
	}

	/// What the app lacks to connect: the page, or the Pi's origin.
	enum Missing: CaseIterable {
		case page, origin
	}

	@Test(arguments: Missing.allCases)
	func `before the app connected nothing goes out and no hello is on its way`(missing: Missing) async throws {
		let page = StandInPage()
		let outbox = BridgeOutbox()
		var outcomes: [BridgeOutbox.ScriptOutcome] = []
		outbox.onScript = { outcomes.append($0) }
		if missing != .page { outbox.page = page }
		if missing != .origin { outbox.origin = origin }
		outbox.update(SafeAreas())
		_ = outbox.sendHello()
		outbox.update(values(top: 52))
		outbox.sendPointer(at: CGPoint(x: 10, y: 8), ask: 1)
		outbox.isSpeaking = false
		#expect(outcomes.isEmpty, "no hello was on its way")
		outbox.isSpeaking = true
		outbox.page = page
		outbox.origin = origin
		let hello = try #require(outbox.sendHello())
		try await until("the hello once connected runs") { page.runs.contains("hello \(hello)") }
		#expect(page.runs == ["hello \(hello)"])
	}

	/// How the app leaves the connection its messages waited in.
	enum Cut: CaseIterable {
		/// It signs in anew, to the same Pi.
		case signInAnew
		/// It falls silent (Show anyway) and speaks again.
		case fallSilent
	}

	@Test(arguments: Cut.allCases)
	func `what waits as the app leaves the connection goes nowhere, a waiting pointer too`(cut: Cut) async throws {
		// What was queued in the connection before would reach a document of the sign-in after it.
		let page = StandInPage()
		page.holds = true
		defer { page.release() }
		let outbox = connected(to: page)
		_ = outbox.sendHello()
		outbox.update(values(top: 52))
		outbox.sendPointer(at: CGPoint(x: 10, y: 8), ask: 1)
		outbox.sendPointer(at: CGPoint(x: 20, y: 8), ask: 2)
		try await until("the hello runs") { page.runs == ["hello 1"] }
		switch cut {
		case .signInAnew:
			outbox.origin = origin
		case .fallSilent:
			outbox.isSpeaking = false
			outbox.isSpeaking = true
		}
		let hello = try #require(outbox.sendHello())
		page.holds = false
		page.finishRun()
		// By the time it runs, the pointer before it ended its turn: one kept behind it would have gone out now.
		try await until("the hello after it runs") { page.runs.contains("hello \(hello)") }
		outbox.update(values(top: 53))
		outbox.sendPointer(at: CGPoint(x: 30, y: 8), ask: 3)
		try await until("the pointer after it runs") { page.runs.contains("pointer 3") }
		#expect(page.runs == ["hello 1", "hello \(hello)", "values 4", "pointer 3"])
	}

	@Test func `values changed while values wait to go out go with them, once, the latest`() async throws {
		// A live resize changes the values each frame, faster than the page runs scripts: a queue of stale values
		// would keep the page behind the window after it stopped.
		let page = StandInPage()
		page.holds = true
		defer { page.release() }
		let outbox = connected(to: page)
		_ = outbox.sendHello()
		for top in 1...20 { outbox.update(values(top: CGFloat(top))) }
		#expect(outbox.sequence == 2, "one values waits, taking the changes after it")
		try await until("the hello runs") { page.runs == ["hello 1"] }
		outbox.update(values(top: 21))
		page.finishRun()
		try await until("the values run") { page.runs == ["hello 1", "values 2"] }
		#expect(page.messages.last == .values(sequence: 2, values: values(top: 21)))
		// Its run started: a change from now is the next values'.
		outbox.update(values(top: 22))
		page.finishRun()
		try await until("the next values run") { page.runs == ["hello 1", "values 2", "values 3"] }
		#expect(page.messages.last == .values(sequence: 3, values: values(top: 22)))
	}

	@Test func `a hello behind waiting values carries the latest values too`() async throws {
		// The waiting values take the values as they run: a hello holding older ones would put them back after.
		let page = StandInPage()
		page.holds = true
		defer { page.release() }
		let outbox = connected(to: page)
		_ = outbox.sendHello()
		outbox.update(values(top: 1))
		let hello = try #require(outbox.sendHello())
		outbox.update(values(top: 2))
		try await until("the first hello runs") { page.runs == ["hello 1"] }
		page.holds = false
		page.finishRun()
		try await until("the hello runs") { page.runs == ["hello 1", "values 2", "hello \(hello)"] }
		#expect(
			page.messages.dropFirst() == [
				.values(sequence: 2, values: values(top: 2)), .hello(sequence: hello, values: values(top: 2)),
			])
	}

	@Test func `only the latest pointer goes out, once the one before was run`() async throws {
		let page = StandInPage()
		page.holds = true
		defer { page.release() }
		let outbox = connected(to: page)
		outbox.sendPointer(at: CGPoint(x: 10, y: 8), ask: 1)
		outbox.sendPointer(at: CGPoint(x: 20, y: 8), ask: 2)
		outbox.sendPointer(at: nil, ask: 3)
		try await until("the first runs") { page.runs == ["pointer 1"] }
		page.holds = false
		page.finishRun()
		try await until("the latest runs") { page.runs == ["pointer 1", "pointer 3"] }
	}

	@Test func `only a drag's latest point goes out once the one before was run, and its drop after it`() async throws {
		let page = StandInPage()
		page.holds = true
		defer { page.release() }
		let outbox = connected(to: page)
		outbox.sendOver(at: CGPoint(x: 10, y: 20))
		outbox.sendOver(at: CGPoint(x: 11, y: 20))
		outbox.sendOver(at: CGPoint(x: 12, y: 20))
		try await until("the first point runs") { page.runs == ["over 10,20"] }
		// The drop is the drag's last word: a point still waiting never comes after it.
		outbox.sendDrop(at: CGPoint(x: 12, y: 20))
		page.holds = false
		page.finishRun()
		try await until("the drop runs") { page.runs == ["over 10,20", "drop 12,20"] }
		outbox.sendOver(at: nil)
		try await until("the drag left") { page.runs.last == "over nil" }
	}

	@Test func `an ask for a file's address goes out while the app speaks, and is not sent while it is silent`()
		async throws
	{
		let page = StandInPage()
		let outbox = connected(to: page)
		#expect(outbox.sendDownload(ask: 1, file: "1.1"))
		try await until("the ask runs") { page.runs == ["download 1"] }
		outbox.isSpeaking = false
		#expect(!outbox.sendDownload(ask: 2, file: "1.1"))
		#expect(!BridgeOutbox().sendDownload(ask: 3, file: "1.1"), "no page")
	}

	@Test func `a route to show goes out while the app speaks, and nowhere while it is silent`() async throws {
		let page = StandInPage()
		let outbox = connected(to: page)
		outbox.sendNavigate(to: "/")
		try await until("the route runs") { page.runs == ["navigate /"] }
		outbox.isSpeaking = false
		outbox.sendNavigate(to: "/w/a")
		outbox.isSpeaking = true
		outbox.sendNavigate(to: "/w/b")
		try await until("the next route runs") { page.runs.count == 2 }
		#expect(page.runs == ["navigate /", "navigate /w/b"])
	}

	@Test func `a pointer given while the app is silent goes nowhere, also once it speaks again`() async throws {
		// Kept, it would go out behind the one on its way once the app speaks again.
		let page = StandInPage()
		page.holds = true
		defer { page.release() }
		let outbox = connected(to: page)
		outbox.sendPointer(at: CGPoint(x: 10, y: 8), ask: 1)
		try await until("the first pointer runs") { page.runs == ["pointer 1"] }
		outbox.isSpeaking = false
		outbox.sendPointer(at: CGPoint(x: 20, y: 8), ask: 2)
		outbox.isSpeaking = true
		let hello = try #require(outbox.sendHello())
		page.holds = false
		page.finishRun()
		// By the time it runs, the first pointer ended its turn: one kept behind it would have gone out now.
		try await until("the hello runs") { page.runs.contains("hello \(hello)") }
		outbox.update(values(top: 52))
		try await until("the values after it run") { page.runs.contains("values 2") }
		#expect(page.runs == ["pointer 1", "hello \(hello)", "values 2"])
	}

	@Test func `a pointer waiting as its page goes away is skipped, the next one still goes out`() async throws {
		let outbox = BridgeOutbox()
		let second = StandInPage()
		weak var first: StandInPage?
		do {
			let page = StandInPage()
			page.holds = true
			defer { page.release() }
			first = page
			outbox.page = page
			outbox.origin = origin
			outbox.update(SafeAreas())
			_ = outbox.sendHello()
			outbox.sendPointer(at: CGPoint(x: 10, y: 8), ask: 1)
			outbox.sendPointer(at: CGPoint(x: 20, y: 8), ask: 2)
			try await until("the hello runs") { page.runs == ["hello 1"] }
			outbox.page = second
			_ = outbox.sendHello()
		}
		// The first pointer's run finds its page gone; the second pointer then goes to the page there now.
		try await until("the hello to the second page runs") { second.runs.contains("hello 2") }
		#expect(first == nil)
		outbox.update(values(top: 52))
		try await until("the values after it run") { second.runs.contains("values 3") }
		#expect(second.runs == ["hello 2", "pointer 2", "values 3"])
	}

	@Test func `only the latest hello that ran is delivered, and is on its way no more`() async throws {
		let page = StandInPage()
		let outbox = connected(to: page)
		var outcomes: [BridgeOutbox.ScriptOutcome] = []
		outbox.onScript = { outcomes.append($0) }
		_ = outbox.sendHello()
		_ = outbox.sendHello()
		outbox.update(values(top: 52))
		try await until("the values after them ran") { page.runs == ["hello 1", "hello 2", "values 3"] }
		#expect(outcomes == [.delivered])
		outbox.isSpeaking = false
		#expect(outcomes == [.delivered], "falling silent delivers no hello that ran")
	}

	@Test func `values changed while the app is silent go with the hello after it, not on their own`() async throws {
		let page = StandInPage()
		let outbox = connected(to: page)
		outbox.isSpeaking = false
		outbox.update(values(top: 1))
		outbox.update(values(top: 2))
		outbox.isSpeaking = true
		let hello = try #require(outbox.sendHello())
		try await until("the hello runs") { page.runs.contains("hello \(hello)") }
		#expect(page.messages == [.hello(sequence: hello, values: values(top: 2))])
	}

	@Test func `a script's failure counts only while no later hello went out`() async throws {
		// ERNDL-1185, D1: a failure before the fresh hello is that hello's to carry, so it must not end its retry.
		let page = StandInPage()
		page.holds = true
		defer { page.release() }
		let outbox = connected(to: page)
		var outcomes: [BridgeOutbox.ScriptOutcome] = []
		outbox.onScript = { outcomes.append($0) }
		_ = outbox.sendHello()
		outbox.update(values(top: 52))
		try await until("the hello runs") { page.runs == ["hello 1"] }
		page.failRun()
		try await until("the values run") { page.runs == ["hello 1", "values 2"] }
		#expect(outcomes == [.failed], "the hello's")
		_ = outbox.sendHello()
		page.failRun()
		try await until("the fresh hello runs") { page.runs == ["hello 1", "values 2", "hello 3"] }
		#expect(outcomes == [.failed], "the values' failure is the fresh hello's to carry")
		page.finishRun()
		outbox.update(values(top: 53))
		try await until("the values after it run") { page.runs.contains("values 4") }
		#expect(outcomes == [.failed, .delivered])
		page.failRun()
		try await until("the values' failure reported") { outcomes.count == 3 }
		#expect(outcomes == [.failed, .delivered, .failed], "a failure since the latest hello")
	}

	@Test func `a hello on its way as the app falls silent is delivered at once, its outcome dropped`() async throws {
		// Show anyway between a retry's hello and its outcome would leave the retry asking.
		let page = StandInPage()
		page.holds = true
		defer { page.release() }
		let outbox = connected(to: page)
		var outcomes: [BridgeOutbox.ScriptOutcome] = []
		outbox.onScript = { outcomes.append($0) }
		_ = outbox.sendHello()
		try await until("the hello runs") { page.runs == ["hello 1"] }
		outbox.isSpeaking = false
		#expect(outcomes == [.delivered])
		page.failRun()
		outbox.isSpeaking = true
		page.holds = false
		outbox.update(values(top: 52))
		try await until("the values after it ran") { page.runs == ["hello 1", "values 2"] }
		#expect(outcomes == [.delivered], "its failure dropped")
		outbox.isSpeaking = false
		#expect(outcomes == [.delivered], "none on its way: nothing reported")
	}

	@Test func `a hello waiting to go out as the app falls silent is delivered at once and never runs`() async throws {
		let page = StandInPage()
		let outbox = connected(to: page)
		var outcomes: [BridgeOutbox.ScriptOutcome] = []
		outbox.onScript = { outcomes.append($0) }
		_ = outbox.sendHello()
		outbox.isSpeaking = false
		#expect(outcomes == [.delivered])
		outbox.isSpeaking = true
		outbox.update(values(top: 52))
		try await until("the values after it run") { page.runs.contains("values 2") }
		#expect(page.runs == ["values 2"])
		#expect(outcomes == [.delivered])
	}

	@Test func `a hello on its way as the app signs in anew is never reported`() async throws {
		let page = StandInPage()
		page.holds = true
		defer { page.release() }
		let outbox = connected(to: page)
		var outcomes: [BridgeOutbox.ScriptOutcome] = []
		outbox.onScript = { outcomes.append($0) }
		_ = outbox.sendHello()
		try await until("the hello runs") { page.runs == ["hello 1"] }
		outbox.origin = origin
		outbox.isSpeaking = false
		#expect(outcomes.isEmpty, "not on its way once signed in anew")
		outbox.isSpeaking = true
		page.holds = false
		page.finishRun()
		outbox.update(values(top: 52))
		try await until("the values after it ran") { page.runs == ["hello 1", "values 2"] }
		#expect(outcomes.isEmpty, "its run dropped")
	}

	@Test func `the table's hello goes out, and the table takes said with its number`() async throws {
		let page = StandInPage()
		let outbox = connected(to: page)
		#expect(outbox.execute(.hello) == .said(hello: 1))
		try await until("the hello runs") { !page.messages.isEmpty }
		#expect(page.messages == [.hello(sequence: 1, values: SafeAreas())])
	}

	/// Why the app says no `hello` the table asked for.
	enum Unsaid: CaseIterable {
		/// It is silent (shown anyway, or signed out).
		case silent
		/// The window has no values yet.
		case unmeasured
	}

	@Test(arguments: Unsaid.allCases)
	func `a hello the app does not say is delivered, as nothing said can fail`(unsaid: Unsaid) async throws {
		let page = StandInPage()
		let outbox = BridgeOutbox()
		outbox.page = page
		outbox.origin = origin
		switch unsaid {
		case .silent:
			outbox.update(SafeAreas())
			outbox.isSpeaking = false
		case .unmeasured:
			break
		}
		#expect(outbox.execute(.hello) == .delivered)
		// Speaking and measured again, so values go out: a hello that went out would hold their number 1.
		outbox.isSpeaking = true
		if unsaid == .unmeasured { outbox.update(SafeAreas()) }
		outbox.update(values(top: 52))
		// The values after it take the first number, and are the first to run: no hello went out.
		try await until("the values after it run") { !page.messages.isEmpty }
		#expect(page.runs == ["values 1"])
	}

	/// The Pi's origin, as the window's table names it.
	nonisolated static let pi = URL(string: "http://127.0.0.1:8789")!

	// Shown anyway; covered after it (a `bye`), loading and still silent; signed out.
	@Test(arguments: [
		WindowState.shown(WindowState.Shown(origin: pi, bridge: .silent(latestHello: nil))),
		.loading(WindowState.Loading(origin: pi, document: true, bridge: .silent(latestHello: nil))),
		.signedOut(origin: pi),
	])
	func `a silent window is sent nothing, also when its values change`(state: WindowState) async throws {
		let page = StandInPage()
		let outbox = connected(to: page)
		outbox.speak(as: state)
		outbox.update(values(top: 52))
		outbox.sendPointer(at: CGPoint(x: 10, y: 8), ask: 1)
		#expect(outbox.execute(.hello) == .delivered)
		outbox.speak(as: .shown(WindowState.Shown(origin: Self.pi, bridge: .asking(4))))
		outbox.update(values(top: 53))
		// The values once it speaks again are the first to run: nothing went out while it was silent.
		try await until("the values once it speaks run") { !page.messages.isEmpty }
		#expect(page.runs == ["values 2"])
	}

	@Test(arguments: [
		WindowState.Effect.ask, .wait, .open(origin: pi), .check(origin: pi), .redeem(origin: pi),
		.load(origin: pi, route: "/"), .reload(origin: pi, route: "/"), .giveAgain,
	])
	func `an effect that is not the bridge's sends nothing and leads to no event`(effect: WindowState.Effect)
		async throws
	{
		let page = StandInPage()
		let outbox = connected(to: page)
		#expect(outbox.execute(effect) == nil)
		outbox.update(values(top: 52))
		// The values after it take the first number, and are the first to run: the effect sent nothing.
		try await until("the values after it run") { !page.messages.isEmpty }
		#expect(page.runs == ["values 1"])
	}

	@Test func `messages waiting to go out keep no released page alive`() {
		let outbox = BridgeOutbox()
		weak var released: StandInPage?
		do {
			let page = StandInPage()
			released = page
			outbox.page = page
			outbox.origin = origin
			outbox.update(SafeAreas())
			_ = outbox.sendHello()
			for top in 1...20 { outbox.update(values(top: CGFloat(top))) }
		}
		// The main actor has not yielded: no message has gone out yet.
		#expect(released == nil)
	}
}

/// A page that runs the outbox's scripts as the test says: each run is recorded as it starts, and ends at once, or,
/// while the page `holds`, when the test ends it.
private final class StandInPage: BridgeOutbox.Page {
	/// The messages whose scripts started, in order.
	private(set) var messages: [HostMessage] = []
	/// The origin each script started for.
	private(set) var origins: [Origin] = []
	/// Whether a run waits for the test to end it.
	var holds = false
	/// The runs waiting for the test, the oldest first.
	private var waiting: [CheckedContinuation<Void, any Error>] = []

	/// A script's failure, as WebKit throws one.
	private struct Failure: Error {}

	/// The messages whose scripts started, by kind and number: `hello 1`, `values 2`, `pointer 3`, `download 4`, and
	/// a drag's points: `over 10,20`, `over nil`, `drop 10,20`; a route to show: `navigate /`.
	var runs: [String] {
		messages.map { message in
			switch message {
			case .hello(let sequence, _): "hello \(sequence)"
			case .values(let sequence, _): "values \(sequence)"
			case .pointer(let ask, _): "pointer \(ask)"
			case .download(let ask, _): "download \(ask)"
			case .over(let at): "over \(at.map { "\(Int($0.x)),\(Int($0.y))" } ?? "nil")"
			case .drop(let at): "drop \(Int(at.x)),\(Int(at.y))"
			case .navigate(let key): "navigate \(key)"
			}
		}
	}

	func runScript(_ message: HostMessage, origin: Origin) async throws {
		messages.append(message)
		origins.append(origin)
		guard holds else { return }
		try await withCheckedThrowingContinuation { waiting.append($0) }
	}

	/// Ends the run that waited longest: it ran.
	func finishRun() {
		waiting.removeFirst().resume()
	}

	/// Ends the run that waited longest: it failed.
	func failRun() {
		waiting.removeFirst().resume(throwing: Failure())
	}

	/// Holds no run from now and ends every one still waiting, as run: a test that ends early strands no task.
	func release() {
		holds = false
		while !waiting.isEmpty { finishRun() }
	}
}
