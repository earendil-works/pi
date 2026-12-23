// A window's page model (PageModel.swift) with stand-ins around it and no WebKit or window: its Pi (StandInView.swift),
// its page, its bridge's outbox to a page that runs the scripts (StandInPage.swift), and the runs the test starts, all
// ended with the test (`end()`). The page's navigations and messages reach the model as PageHost.swift and
// HostBridge.swift tell them, from the test.

import Foundation
import Testing

@testable import PiCore

/// A window's page model with stand-ins around it.
@MainActor
final class WindowUnderTest {
	let pi: StandInPi
	let view: StandInView
	/// The page the bridge's scripts run in.
	let page = StandInPage()
	let outbox = BridgeOutbox()
	let model: PageModel
	/// The runs the test started.
	private(set) var runs: [Task<Void, Never>] = []

	/// A window on `pi` starting as `machine` (a window just opened, loading `route` once signed in), its safe areas
	/// measured or not, waiting for its Pi on `clock`.
	init(
		_ pi: StandInPi, route: String? = nil, machine: WindowMachine? = nil, measured: Bool = true,
		clock: any Clock<Duration> = ContinuousClock()
	) {
		self.pi = pi
		view = StandInView(pi, measured: measured)
		outbox.page = page
		if measured { outbox.update(SafeAreas()) }
		model = PageModel(
			machine ?? WindowMachine(route: route), connection: pi.connection, storeID: pi.store, outbox: outbox,
			clock: clock)
		model.attach(view)
		view.pointerOutbox = outbox
	}

	/// What the window shows.
	var state: WindowState { model.state }

	/// The number of the latest `hello` the app sent, while the window waits for its `ready` or shows its answer.
	var asked: Int? { model.state.awaitedNumber }

	/// Starts a run of the model, as SwiftUI's task does.
	@discardableResult func run() -> Task<Void, Never> {
		let run = Task { await model.run() }
		runs.append(run)
		return run
	}

	/// Lets everything held go, and ends every run: nothing of the test goes on after it.
	func end() async {
		pi.release()
		page.release()
		for run in runs { run.cancel() }
		for run in runs { await run.value }
	}

	// MARK: - The page

	/// A navigation of the main frame starts.
	func start() {
		view.isLoading = true
		model.navigationStarted()
	}

	/// A document at `route` on the Pi's origin (or at `url`) commits.
	func commit(_ route: String) {
		commit(url: URL(string: pi.origin.absoluteString + route)!)
	}

	/// A document at `url` commits.
	func commit(url: URL) {
		view.address = url
		model.committed()
	}

	/// The navigation under way finishes, nothing more loading.
	func finish() {
		view.isLoading = false
		model.finished()
	}

	/// A whole navigation to `route`: started, committed, finished.
	func navigate(to route: String) {
		start()
		commit(route)
		finish()
	}

	/// The navigation under way fails with the URL error `code`, before its commit or after it, nothing more loading
	/// unless `loading`.
	func fail(_ code: URLError.Code, afterCommit: Bool = false, loading: Bool = false) {
		view.isLoading = loading
		let error = URLError(code)
		model.failed(afterCommit ? .afterCommit(error) : .beforeCommit(error))
	}

	/// The page's web content process ends as WebKit tells it: the web view has no address, a navigation's finish comes
	/// first, then the end.
	func crash() {
		view.hasAddress = false
		view.isLoading = false
		model.finished()
		model.failed(.processEnded)
		view.hasAddress = true
	}

	/// The window's safe areas are measured.
	func measure() {
		view.isMeasured = true
		model.measured(SafeAreas())
	}

	/// The page's bridge says `message`.
	func say(_ message: PageMessage) {
		model.take(message)
	}

	/// The page says `ready` to the latest `hello` the app sent.
	func ready() throws {
		say(.ready(sequence: try #require(asked)))
	}

	/// The page says `ready` with the largest number there is: it counts for any `hello` the window waits for.
	func readyForAny() {
		say(.ready(sequence: (1 << 53) - 1))
	}

	// MARK: - Signing in

	/// How many loads the model asked for before the latest sign-in's document loaded.
	private var loadsBeforeSignIn = 0

	/// Waits for the sign-in's document to be asked for, and loads it.
	func openSignIn() async throws {
		try await until("the sign-in's document asked for") {
			view.loads[loadsBeforeSignIn...].contains("open /_pi-roam/signed-in")
		}
		navigate(to: PageRoute.signedInPath)
		loadsBeforeSignIn = view.loads.count
	}

	/// Waits for the route's load after the sign-in's document, and loads it: its document committed, covered.
	func loadRoute() async throws {
		try await until("the route asked for") {
			view.loads[loadsBeforeSignIn...].contains { $0.hasPrefix("load ") }
		}
		let load = try #require(view.loads[loadsBeforeSignIn...].last { $0.hasPrefix("load ") })
		navigate(to: String(load.dropFirst("load ".count)))
	}

	/// Signs in from a window just opened or a sign-in started, and loads the route: its document committed, covered.
	func signIn() async throws {
		try await openSignIn()
		try await loadRoute()
	}

	/// Signs in, loads the route and shows it, once the page ran the `hello` it answered.
	func show() async throws {
		try await signIn()
		try await heard()
		try ready()
	}

	/// Waits until the app said `hello` to the document there and the page ran it.
	func heard() async throws {
		try await until("the app said hello") { asked != nil }
		let hello = "hello \(try #require(asked))"
		try await until("the page ran the app's hello") { page.runs.contains(hello) }
	}
}
