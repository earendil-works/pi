// A window's page as the page model's tests stand it in (PageModel.swift's `PageView`), with no WebKit and no window:
// what the model asked of it, recorded (loads, reloads, the states it followed, the pointer given again, the answers
// passed on, the drag of files, the history and the directory asked); its address, loading and measurement as the test
// sets them; and the sign-in's scripts answered as Pi Roam's `/_pi-roam/signed-in` and the document's storage would
// (`StandInPi`).

import Foundation

@testable import PiCore

/// A Pi as the page model's tests meet it: its connection, the sign-ins it accepts, the owner links' posts and the
/// checks it answers, each of which the test can hold.
@MainActor
final class StandInPi {
	/// Its page's origin.
	let origin: URL
	/// Its data store's identifier: a test's own, as the sign-ins in flight are the app's.
	let store: UUID
	/// Its connection, giving `origin` (`connection.answer = nil`: no Pi answers).
	let connection: StandInConnection
	/// The sign-ins it accepts.
	var accepted: Set<String> = []
	/// The sign-in its origin's storage keeps, as its documents read it at once, unless a document keeps a copy of its
	/// own (`StandInView.hasOwnStorage`).
	var stored: String?
	/// How many of the next posts it refuses: their links were used up meanwhile.
	var refusals = 0
	/// Whether it answers the sign-in's requests: none, the scripts fail.
	var answers = true
	/// The owner links' posts that reached it.
	private(set) var posts = 0
	/// The sign-ins it gave, in order.
	private(set) var redeemed: [String] = []
	/// The sign-ins it was asked about, in order.
	private(set) var checks: [String] = []
	/// Whether posts wait for the test (`release`).
	var holdsPosts = false
	/// The sign-in whose checks wait for the test (`release`), if any.
	var holdsChecks: String?
	/// The requests waiting for the test.
	private var waiting: [CheckedContinuation<Void, Never>] = []

	/// A Pi at `origin` that answers at once, its data store `store`.
	init(origin: URL = URL(string: "http://127.0.0.1:8789")!, store: UUID = UUID()) {
		self.origin = origin
		self.store = store
		connection = StandInConnection(answer: origin)
	}

	/// The sign-in a link's `token` gives.
	static func signIn(for token: String) -> String { "signed-in-\(token)" }

	/// Answers the post of the owner link whose token is `token`: the sign-in it gives, or none when refused.
	fileprivate func post(_ token: String) async -> String? {
		posts += 1
		if holdsPosts { await withCheckedContinuation { waiting.append($0) } }
		guard refusals == 0 else {
			refusals -= 1
			return nil
		}
		let signIn = Self.signIn(for: token)
		accepted.insert(signIn)
		redeemed.append(signIn)
		return signIn
	}

	/// Answers whether `token` is a sign-in it accepts.
	fileprivate func check(_ token: String) async -> Bool {
		checks.append(token)
		if holdsChecks == token { await withCheckedContinuation { waiting.append($0) } }
		return accepted.contains(token)
	}

	/// Lets the request that waited longest go on, holding the next ones still.
	func letOneThrough() {
		waiting.removeFirst().resume()
	}

	/// Lets every request waiting go on, and holds none from now on.
	func release() {
		holdsPosts = false
		holdsChecks = nil
		for request in waiting { request.resume() }
		waiting = []
		connection.release()
	}
}

/// A window's page with no WebKit and no window, recording what its model asks of it.
@MainActor
final class StandInView: @MainActor PageView {
	/// The Pi whose sign-in the page's scripts reach.
	let pi: StandInPi
	/// The address of the document it shows.
	var address: URL?
	var hasAddress = true
	var isLoading = false
	var isMeasured: Bool
	/// Whether the document keeps a copy of its origin's storage of its own, as a web content process does until WebKit
	/// hands it a change (none: it reads and writes the Pi's at once).
	var hasOwnStorage = false
	/// The document's own copy of its origin's storage, while it keeps one.
	private var ownStored: String?

	/// The sign-in the document's storage keeps.
	var stored: String? {
		get { hasOwnStorage ? ownStored : pi.stored }
		set {
			if hasOwnStorage { ownStored = newValue } else { pi.stored = newValue }
		}
	}

	/// What the model loaded, in order: `open /_pi-roam/signed-in` (with its time limit), `load <route>`, `reload`.
	private(set) var loads: [String] = []
	/// The time limit of the latest `open`.
	private(set) var openTimeout: TimeInterval?
	/// The states it was shown, one per transition.
	private(set) var shown: [WindowState] = []
	/// How many times the pointer was given again.
	private(set) var givenAgain = 0
	/// The outbox a pointer given again goes out through, as the window's drag gives it (none: it goes nowhere).
	weak var pointerOutbox: BridgeOutbox?
	/// The page's answers about the pointer passed on.
	private(set) var answers: [PointerAnswer] = []
	/// The page's preferences followed.
	private(set) var appearances: [Appearance] = []
	/// What the drag of files was told: `reset`, `offer <count>`, `download <ask>`.
	private(set) var fileDrag: [String] = []
	/// How many times the history moved.
	private(set) var historyMoves = 0
	/// How many times the Pi stopped answering.
	private(set) var stoppedAnswering = 0
	/// How many sign-in scripts ran in the page.
	private(set) var scripts = 0

	/// A page of `pi`, measured or not.
	init(_ pi: StandInPi, measured: Bool = true) {
		self.pi = pi
		isMeasured = measured
	}

	func load(_ request: URLRequest) {
		guard let url = request.url else { return }
		guard url.path() == PageRoute.signedInPath else {
			loads.append("load " + (PageRoute.route(of: url) ?? url.path()))
			return
		}
		loads.append("open " + url.path())
		openTimeout = request.timeoutInterval
	}

	func reload() {
		loads.append("reload")
	}

	func show(_ state: WindowState, changed: Bool) {
		shown.append(state)
	}

	func giveAgain() {
		givenAgain += 1
		pointerOutbox?.sendPointer(at: nil, ask: givenAgain)
	}

	func take(_ answer: PointerAnswer) {
		answers.append(answer)
	}

	func follow(_ preference: Appearance) {
		appearances.append(preference)
	}

	func follow(_ change: FileDragChange) {
		switch change {
		case .reset: fileDrag.append("reset")
		case .offered(let files): fileDrag.append("offer \(files.count)")
		case .answered(let ask, _): fileDrag.append("download \(ask)")
		}
	}

	func historyMoved() {
		historyMoves += 1
	}

	func piStoppedAnswering() {
		stoppedAnswering += 1
	}

	/// Runs one of the sign-in's scripts (PageSignIn.swift), told by its arguments, as the document of
	/// `/_pi-roam/signed-in` and the Pi would: a redeem posts its `link`, a keep has `over`, a check has neither.
	@MainActor func evaluate(_ script: String, arguments: sending [String: Any]) async throws -> Any? {
		scripts += 1
		let origin = (arguments["origin"] as? String).flatMap(URL.init(string:))
		guard let origin, let address, PageRoute.isSignInDocument(address, of: origin), pi.answers else {
			return "failed"
		}
		if arguments["link"] != nil {
			guard let signIn = await pi.post(arguments["token"] as? String ?? "") else { return "refused" }
			stored = signIn
			return ["kept": signIn]
		}
		if arguments.keys.contains("over") {
			guard stored == arguments["over"] as? String else { return "other" }
			stored = arguments["token"] as? String
			return "kept"
		}
		guard let kept = arguments["token"] as? String ?? stored else { return "none" }
		return await pi.check(kept) ? ["valid": kept] : ["refused": kept]
	}
}
