// The app's messages to the page (ERNDL-1474; the wire format: HostBridgeWire.swift), numbered and in order, over the
// page that runs their scripts (HostBridge.swift gives WebKit's):
//
// - The page says `hello` as its bridge starts; the app answers with its own `hello` (`sendHello()`): its values,
//   numbered. It sends one after each commit too. The page answers each with `ready` once those values (or newer) are
//   on screen, a page with no sign-in with `signedOut` first, numbered as the `hello` it answers (`signed-out.ts`);
//   when to uncover is the window's state's (WindowState.swift). A change of the values is `values` (`update(_:)`),
//   not answered. The page renders under the cover until the app's `hello` comes: nothing goes into the page before
//   its scripts run.
// - Every message the app sends with values takes the next number (`sequence`): it grows, and never starts again for
//   this outbox's page, also not at a sign-in, so a number of the document before never counts for the next.
// - The pointer in the titlebar area goes to the page as `pointer` (`sendPointer(at:ask:)`), numbered by the pointer
//   (PagePointer.swift), the latest one once the one before was delivered.
// - The messages go out one after the other, in the order sent (each is a script run in the page): a pointer given
//   again after a `hello` reaches the page after it, and the page takes no pointer before its first `hello`
//   (ERNDL-1474, section 4, the host's rule 4). The script runs in whatever document the page holds then (it
//   dispatches only in one on the Pi's origin). How each ended goes to the window (`onScript`, ERNDL-1185, D1): the
//   latest `hello` that ran, and a failed script sent since the latest `hello` (an earlier one's is carried by that
//   `hello`, which gives the page everything again).
// - Signed in anew (`origin` set), the messages waiting to go out go nowhere. Shown anyway (`isSpeaking` false), the
//   app says nothing until the page's next `hello` or a commit (ERNDL-1474, section 5); signed out, until the window
//   signs in again.
// - The window's table (WindowState.swift) drives the outbox through two members: after each transition the app speaks
//   as the state says (`speak(as:)`), then each effect goes out through `execute(_:)`, which gives the table the event
//   that follows it.

import CoreGraphics

/// The app's messages to one page: numbered, one at a time in the order sent, the pointer's moves coalesced.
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
			// A pointer waiting behind one on its way is the connection's before too.
			nextPointer = nil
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
			if isHelloInFlight {
				isHelloInFlight = false
				onScript?(.delivered)
			}
		}
	}
	/// The number of the values sent last: it grows with each, never starting again.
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
	/// The message sent last, while it is on its way: the next one waits for it.
	private var sending: Task<Void, Never>?
	/// The pointer still to give the page (its point `nil`: it left the area), while one given before is on its way.
	private var nextPointer: Pointer?
	/// Whether a pointer given to the page is on its way.
	private var isPointerInFlight = false

	/// A pointer to give the page: its number, and its point in the titlebar area (`nil`: it left it).
	private struct Pointer {
		var ask: Int
		var at: CGPoint?
	}

	/// Takes the window's values: the first are kept for the next `hello`, which carries them (no document has heard
	/// of any yet); a change goes to the page with a new number (`values`).
	///
	/// - Parameters:
	///   - areas: The window's values.
	///   - isolation: The caller's actor, on which the script's run comes back.
	func update(_ areas: SafeAreas, isolation: isolated any Actor = #isolation) {
		let changed = current != nil
		current = areas
		guard changed else { return }
		sequence += 1
		send(.values(sequence: sequence, values: areas), isolation: isolation)
	}

	/// Sends the page the app's `hello`: the current values with a new number, which it returns (none before any
	/// values, or while the app is silent).
	///
	/// The page's `ready` with that number or a later one answers it.
	///
	/// - Parameter isolation: The caller's actor, on which the script's run comes back.
	/// - Returns: The `hello`'s number.
	func sendHello(isolation: isolated any Actor = #isolation) -> Int? {
		guard let current, isSpeaking else { return nil }
		helloGeneration += 1
		// On its way only if it goes out at all: one that never goes out has no outcome to wait for.
		isHelloInFlight = page != nil && origin != nil
		sequence += 1
		send(.hello(sequence: sequence, values: current), isolation: isolation)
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

	/// Sends `message` to the page once the message before it was run, then calls `done`.
	///
	/// Nothing goes out before the app connected.
	private func send(_ message: HostMessage, isolation: isolated any Actor, done: (() -> Void)? = nil) {
		guard let page, let origin, isSpeaking else {
			done?()
			return
		}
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
			// A document that went away meanwhile (a navigation) says `hello` once its bridge starts, and the app
			// answers it then. Shown anyway meanwhile, what waited goes nowhere either.
			if self?.connectionGeneration == connectionAtSend, let page {
				let outcome: ScriptOutcome?
				do {
					try await page.runScript(message, origin: origin)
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
