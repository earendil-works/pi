// The app's messages to the page (ERNDL-1474; the wire format: HostBridgeWire.swift), numbered and in order, over the
// page that runs their scripts (HostBridge.swift gives WebKit's). A message carrying values reads the window's latest
// as it runs, so values that change faster than the page runs scripts (each frame of a live resize) go out once, not
// as a queue of stale ones the page would work through after the window stopped. The page says `hello` as its bridge starts and the
// app answers with its own (`sendHello()`), also after each commit; when to uncover is the window's state's
// (WindowState.swift). Each message is a script run in the page, one after the other in the order sent: a pointer given
// again after a `hello` reaches the page after it, and the page takes no pointer before its first `hello` (ERNDL-1474,
// section 4, the host's rule 4).
//
// The window's table drives the outbox through two members: after each transition the app speaks as the state says
// (`speak(as:)`), then each effect goes out through `execute(_:)`, which gives the table the event that follows it.

import CoreGraphics

/// The app's messages to one page: numbered, one at a time in the order sent, the values' changes and the pointer's
/// moves coalesced.
///
/// Used from one actor, the window's: each method that sends takes the caller's isolation, and the scripts' runs come
/// back on it.
final class BridgeOutbox {
	/// The page the scripts run in: WebKit's (HostBridge.swift), or a stand-in.
	protocol Page: AnyObject {
		/// Runs the script that dispatches `message` as `pi-host`, in a document on `origin` only.
		///
		/// - Throws: The script failed: its document went away under it, its process ended, or the page broke what it
		///   uses.
		func runScript(_ message: HostMessage, origin: Origin) async throws
	}

	/// How a script the app sent the page ended.
	enum ScriptOutcome: Equatable {
		/// The app's latest `hello` ran in the page, or can no longer fail: the app fell silent with it on its way.
		case delivered
		/// The script failed: its document went away under it, its process ended, or the page broke what it uses.
		case failed
	}

	/// The page the messages go to, once it exists; held weakly, also by the messages waiting to go out.
	weak var page: (any Page)?
	/// The Pi's origin, none before the app connected: no message goes to a document on another.
	///
	/// Each setting is a sign-in anew: the messages waiting to go out go nowhere.
	var origin: Origin? {
		didSet {
			connectionGeneration += 1
			// A pointer, a drag's point or values waiting behind one on its way are the connection's before too.
			nextPointer = nil
			nextOver = nil
			waitingValues = nil
			isHelloInFlight = false
		}
	}
	/// How each script the app sent ended (D1): the run of the latest `hello`, and the failure of one sent since it.
	///
	/// None of a sign-in before.
	var onScript: ((ScriptOutcome) -> Void)?
	/// Whether the app speaks the bridge: messages sent while it does not are dropped, and so are those still waiting
	/// to go out as it falls silent.
	///
	/// The latest `hello` on its way then can no longer fail: it is reported `delivered` at once, its own outcome
	/// dropped: a retry waiting for it would otherwise keep asking.
	var isSpeaking = true {
		didSet {
			// Falling silent, not every assignment (the window sets it at each event).
			guard oldValue, !isSpeaking else { return }
			connectionGeneration += 1
			nextPointer = nil
			nextOver = nil
			waitingValues = nil
			if isHelloInFlight {
				isHelloInFlight = false
				onScript?(.delivered)
			}
		}
	}
	/// The number of the values sent last: it grows with each, never starting again, also not at a sign-in, so a number
	/// of the document before never counts for the next.
	private(set) var sequence = 0
	/// How many times the origin was set or the app fell silent: a message waiting to go out goes nowhere once the app
	/// signed in anew or stopped speaking.
	private var connectionGeneration = 0
	/// How many `hello`s the app sent: a script's outcome counts only while no later `hello` went out.
	private var helloGeneration = 0
	/// Whether the outcome of the latest `hello` is still to come.
	private var isHelloInFlight = false
	/// The values given last.
	private var current: SafeAreas?
	/// The number of the `values` waiting to go out, until its run starts: a change meanwhile goes with it.
	private var waitingValues: Int?
	/// The message sent last, while it is on its way: the next one waits for it.
	private var sending: Task<Void, Never>?
	/// The pointer still to give the page (its point `nil`: it left the area), while one given before is on its way.
	private var nextPointer: Pointer?
	/// Whether a pointer given to the page is on its way.
	private var isPointerInFlight = false
	/// Where the page's own drag is over the page still to tell it (`nil` inside: it left), while one told before is
	/// on its way.
	private var nextOver: CGPoint??
	/// Whether a drag's point told the page is on its way.
	private var isOverInFlight = false

	/// A pointer to give the page: its number, and its point in the titlebar area (`nil`: it left it).
	private struct Pointer {
		var ask: Int
		var at: CGPoint?
	}

	/// A message waiting to go out: one carrying values takes the latest as it runs.
	private enum Outgoing {
		case hello(sequence: Int)
		case values(sequence: Int)
		case pointer(ask: Int, at: CGPoint?)
		/// A message carrying no values (a drag's).
		case plain(HostMessage)

		/// The message on the wire with `values`, the latest; none for one carrying values when there are none (only
		/// values given make the outbox send a `hello` or `values`).
		func wire(values: SafeAreas?) -> HostMessage? {
			switch self {
			case .hello(let sequence): values.map { .hello(sequence: sequence, values: $0) }
			case .values(let sequence): values.map { .values(sequence: sequence, values: $0) }
			case .pointer(let ask, let at): .pointer(ask: ask, at: at)
			case .plain(let message): message
			}
		}
	}

	/// Takes the window's values: the first are kept for the next `hello`, which carries them (no document has heard
	/// of any yet); a change goes to the page with a new number (`values`), or with the `values` still waiting to go
	/// out.
	///
	/// - Parameters:
	///   - areas: The window's values.
	///   - isolation: The caller's actor, on which the script's run comes back.
	func update(_ areas: SafeAreas, isolation: isolated any Actor = #isolation) {
		let changed = current != nil
		current = areas
		guard changed, waitingValues == nil else { return }
		sequence += 1
		send(.values(sequence: sequence), isolation: isolation)
	}

	/// Sends the page the app's `hello`: the values current as it runs with a new number, which it returns (none before
	/// any values, or while the app is silent).
	///
	/// The page's `ready` with that number or a later one answers it.
	///
	/// - Parameter isolation: The caller's actor, on which the script's run comes back.
	/// - Returns: The `hello`'s number.
	func sendHello(isolation: isolated any Actor = #isolation) -> Int? {
		guard current != nil, isSpeaking else { return nil }
		helloGeneration += 1
		// On its way only if it goes out at all: one that never goes out has no outcome to wait for.
		isHelloInFlight = page != nil && origin != nil
		sequence += 1
		send(.hello(sequence: sequence), isolation: isolation)
		return sequence
	}

	/// Gives the page the pointer numbered `ask`: its point in the titlebar area, or `nil` once it left it.
	///
	/// The latest only goes out, once the one before was delivered (a pointer moves faster than the page needs to
	/// hear of it). None is kept while the app is silent: it would go out behind one on its way once the app speaks
	/// again.
	///
	/// - Parameters:
	///   - at: The pointer's point in the titlebar area, or `nil`.
	///   - ask: The pointer's number (PagePointer.swift).
	///   - isolation: The caller's actor, on which the script's run comes back.
	func sendPointer(at: CGPoint?, ask: Int, isolation: isolated any Actor = #isolation) {
		guard isSpeaking else { return }
		nextPointer = Pointer(ask: ask, at: at)
		if !isPointerInFlight { flushPointer(isolation: isolation) }
	}

	/// Sends the pointer still to give the page, if any, and the next one once it was run.
	private func flushPointer(isolation: isolated any Actor) {
		guard let next = nextPointer else { return }
		nextPointer = nil
		isPointerInFlight = true
		send(.pointer(ask: next.ask, at: next.at), isolation: isolation) { [weak self] in
			self?.isPointerInFlight = false
			self?.flushPointer(isolation: isolation)
		}
	}

	/// Asks the page for the download address of file `file` of its latest drag (FileDrag.swift), numbered `ask`.
	///
	/// - Parameters:
	///   - ask: The ask's number, which the page's answer says.
	///   - file: The file's id in the page's `drag`.
	///   - isolation: The caller's actor, on which the script's run comes back.
	/// - Returns: Whether the ask goes out: none while the app is silent or before it connected.
	func sendDownload(ask: Int, file: String, isolation: isolated any Actor = #isolation) -> Bool {
		guard page != nil, origin != nil, isSpeaking else { return false }
		send(.plain(.download(ask: ask, file: file)), isolation: isolation)
		return true
	}

	/// Tells the page where its own drag the app carries is over it (`nil`: it left).
	///
	/// The latest only goes out, once the one before was delivered, as the pointer's (a drag moves faster than the page
	/// needs to hear of it).
	///
	/// - Parameters:
	///   - at: The drag's point in the page, or `nil`.
	///   - isolation: The caller's actor, on which the script's run comes back.
	func sendOver(at: CGPoint?, isolation: isolated any Actor = #isolation) {
		guard isSpeaking else { return }
		nextOver = .some(at)
		if !isOverInFlight { flushOver(isolation: isolation) }
	}

	/// Tells the page its own drag the app carries was dropped on it at `at`, after every point told before.
	///
	/// - Parameters:
	///   - at: Where the drag was dropped, in the page.
	///   - isolation: The caller's actor, on which the script's run comes back.
	func sendDrop(at: CGPoint, isolation: isolated any Actor = #isolation) {
		// A point still waiting would come after the drop: the drop is the drag's last word.
		nextOver = nil
		send(.plain(.drop(at: at)), isolation: isolation)
	}

	/// Has the page show the route `key` in a new history entry, without a reload (capability `route`).
	///
	/// - Parameters:
	///   - key: The route: a path with its query.
	///   - isolation: The caller's actor, on which the script's run comes back.
	func sendNavigate(to key: String, isolation: isolated any Actor = #isolation) {
		send(.plain(.navigate(key: key)), isolation: isolation)
	}

	/// Sends the drag's point still to tell the page, if any, and the next one once it was run.
	private func flushOver(isolation: isolated any Actor) {
		guard let next = nextOver else { return }
		nextOver = nil
		isOverInFlight = true
		send(.plain(.over(at: next)), isolation: isolation) { [weak self] in
			self?.isOverInFlight = false
			self?.flushOver(isolation: isolation)
		}
	}

	/// Sends `message` to the page once the message before it was run, then calls `done`.
	///
	/// Nothing goes out before the app connected.
	private func send(_ message: Outgoing, isolation: isolated any Actor, done: (() -> Void)? = nil) {
		guard let page, let origin, isSpeaking else {
			done?()
			return
		}
		if case .values(let sequence) = message { waitingValues = sequence }
		let before = sending
		let connectionAtSend = connectionGeneration
		// The page held weakly, and only once the message before was run: a message waiting keeps no closed page
		// alive, and one of a sign-in given up meanwhile goes nowhere.
		let isHello = if case .hello = message { true } else { false }
		let helloGenerationAtSend = helloGeneration
		sending = Task { [weak self, weak page] in
			// Run on the caller's actor, as the outbox's state is.
			_ = isolation
			await before?.value
			// From here a change of the values waits for the next `values`: these take the current ones now.
			if case .values(let sequence) = message, self?.waitingValues == sequence { self?.waitingValues = nil }
			// A document that went away meanwhile (a navigation) says `hello` once its bridge starts, and the app
			// answers it then. Shown anyway meanwhile, what waited goes nowhere either.
			if self?.connectionGeneration == connectionAtSend, let page, let wire = message.wire(values: self?.current)
			{
				let outcome: ScriptOutcome?
				do {
					try await page.runScript(wire, origin: origin)
					outcome = isHello ? .delivered : nil
				} catch {
					outcome = .failed
				}
				if let outcome, let self, self.connectionGeneration == connectionAtSend,
					self.helloGeneration == helloGenerationAtSend
				{
					if isHello { self.isHelloInFlight = false }
					self.onScript?(outcome)
				}
			}
			done?()
		}
	}
}

// MARK: - The window's table

extension BridgeOutbox {
	/// Speaks the bridge while the window's state does: silent while shown anyway and while signed out.
	///
	/// Call it after each transition of the table, before running its effects (`execute(_:)`): they go out, or not, as
	/// the state they lead to says.
	///
	/// - Parameter state: The state the table moved to.
	func speak(as state: WindowState) {
		isSpeaking = state.speaksBridge
	}

	/// Does the bridge's part of an effect of the window's table: the app's `hello` for `hello`.
	///
	/// Apply the event it returns to the table before the next effect: `said` gives the table the number the page's
	/// `ready` answers.
	///
	/// - Parameters:
	///   - effect: The effect the table asked for.
	///   - isolation: The caller's actor, on which the script's run comes back.
	/// - Returns: The table's event that follows: `said` with the `hello`'s number, or `delivered` for one the app did
	///   not say (silent, or not measured yet: the route loads only then, and a `hello` owed meanwhile goes then), as
	///   nothing said can fail and a retry waiting for it would otherwise keep asking; none for an effect that is not
	///   the bridge's.
	func execute(_ effect: WindowState.Effect, isolation: isolated any Actor = #isolation) -> WindowState.Event? {
		guard case .hello = effect else { return nil }
		return sendHello(isolation: isolation).map { .said(hello: $0) } ?? .delivered
	}
}
