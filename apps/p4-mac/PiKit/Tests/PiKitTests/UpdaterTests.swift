// The app's updater (Updater.swift) on bundles of the test's own, each with an Info.plist as the app's, an identifier
// and defaults of its own, and nothing left behind (Astra, review rounds 1 to 3).
//
// UpdaterTests: with no feed, or an empty one (a Debug build's), there is no updater; one with a feed starts only when
// the app starts it (after the move to Applications, PiAppDelegate.swift); with a feed and a valid key Sparkle's
// updater starts and Check for Updates… can run; with a key Sparkle refuses, or a feed that is no http(s) URL with a
// host, it does not start, and the state says updates are unavailable; the feed is the bundle's, not one left in the
// user defaults; Restart to Update runs the install block Sparkle gave with the update that waits, nothing before it
// waits, and again when asked again (a cancelled termination); Sparkle itself delivers its events to the updater; the
// state follows each of them: the start, a check under way and its end (`canCheckForUpdates`), an update that waits,
// and the driver's abort, which drops the update that waited; the app's Info.plist holds the decided keys, and leaves
// the signed feed's failure expiration at Sparkle's default (owner, 2026-12-08).
//
// UpdaterReminderTests, on a clock the test moves, with a question and an activation the test answers: an update that
// waited Sparkle's impatient interval, counted from its ready event, is asked about, and only while Pi is the active
// app (also when Pi left again before the question; owner, 2026-12-08); Later and Restart to Update ask again a week
// after the answer, counted from the moment it was given; the same update again keeps its week, and another one
// replaces it, its reminder and its question, and gets its own week; an abort ends the asking, also just as the week
// ends, while waiting for Pi, and while asked, and an answer to a question whose update went installs nothing.
//
// Not pinned: the gentle reminders (`supportsGentleScheduledUpdateReminders`). Sparkle's standard user driver keeps its
// delegate to itself, and shows a scheduled update only from a real appcast, so only a test with a feed serving one
// could see it. Nor that PiAppDelegate starts the updater only off a read-only volume, after the move's decision (Opus,
// review rounds 15 and 16): the delegate runs the app's own move (its alert), the Pi's start and `Bundle.main`, none of
// which a test can give it without a test mode. Its parts are pinned: the read-only check (AppLocationTests), the
// start running only after the move's decision (AppMoveTests), and the updater waiting for `start()` (here).
import Foundation
import Sparkle
import Testing
@testable import PiKit

/// A bundle with `info` added to an Info.plist as the app's (an identifier of its own, a version), given to `body`.
/// Sparkle keeps its defaults for it in the bundle's own folder (`SUDefaultsDomain`, a plist's path), not in the
/// person's preferences, and probes its installer by the bundle's identifier: so no two fixtures share either, also
/// across test processes (Astra, review rounds 1 and 2). After `body`, also after a failure, the updater's start is
/// let finish (it writes its defaults on the main queue's next turn, SPUUpdater.m, `startUpdater:`) and the defaults
/// are written out before the folder is removed: no write comes after to make it again (`aFixtureLeavesNothingBehind`).
@MainActor private func bundle(_ info: [String: Any], _ body: (Bundle) async throws -> Void) async throws {
	let id = UUID().uuidString
	let folder = FileManager.default.temporaryDirectory.appending(path: "updater-test-\(id)", directoryHint: .isDirectory)
	let contents = folder.appending(path: "Pi.app/Contents", directoryHint: .isDirectory)
	let defaults = folder.appending(path: "defaults").path
	try FileManager.default.createDirectory(at: contents, withIntermediateDirectories: true)
	defer { try? FileManager.default.removeItem(at: folder) }
	let plist: [String: Any] = [
		"CFBundleIdentifier": "com.earendil.pi.dev.updater-test.\(id)", "CFBundleName": "Pi", "CFBundlePackageType": "APPL",
		"CFBundleVersion": "1", "CFBundleShortVersionString": "0.1", "SUDefaultsDomain": defaults,
		// No scheduled check while the test runs: each check is the test's.
		"SUEnableAutomaticChecks": false,
	].merging(info) { $1 }
	try PropertyListSerialization.data(fromPropertyList: plist, format: .xml, options: 0)
		.write(to: contents.appending(path: "Info.plist"))
	var failure: (any Error)?
	do { try await body(try #require(Bundle(url: contents.deletingLastPathComponent()))) } catch { failure = error }
	await withCheckedContinuation { done in DispatchQueue.main.async { done.resume() } }
	CFPreferencesAppSynchronize(defaults as CFString)
	if let failure { throw failure }
}

/// `updater`, started as the app starts it once it stays where it is.
@MainActor func started(_ updater: Updater?) throws -> Updater {
	let updater = try #require(updater)
	updater.start()
	return updater
}

// A test's wait has no deadline of its own (main's e31038eb4): the suite's time limit bounds it (Opus, review round
// 15).
@Suite(.serialized, .timeLimit(.minutes(1))) @MainActor struct UpdaterTests {
	/// A key Sparkle takes: 32 bytes in base64, the size of an EdDSA public key.
	private static let key = Data(repeating: 7, count: 32).base64EncodedString()
	/// A feed nothing answers: a check fails at once, with no network.
	private static let feed = "http://127.0.0.1:9/appcast.xml"

	/// Has Sparkle say that an update waits, with `install` as its install block; the updater takes it over.
	private func waits(_ updater: Updater, _ install: @escaping () -> Void) throws {
		let taken = updater.delegate.updater(
			updater.sparkle, willInstallUpdateOnQuit: try update("2"), immediateInstallationBlock: install)
		#expect(taken, "the app offers the update itself")
	}

	@Test(arguments: [nil, ""]) func noFeedMeansNoUpdater(_ feed: String?) async throws {
		try await bundle(feed.map { ["SUFeedURL": $0, "SUPublicEDKey": Self.key] } ?? ["SUPublicEDKey": Self.key]) {
			#expect(Updater(bundle: $0) == nil)
		}
	}

	@Test func anUpdaterStartsOnlyWhenTheAppStartsIt() async throws {
		// Opus, review round 15: started at once, it checked from the disk image before the move.
		try await bundle(["SUFeedURL": Self.feed, "SUPublicEDKey": Self.key]) {
			let updater = try #require(Updater(bundle: $0))
			#expect(!updater.canCheckForUpdates, "not started")
			updater.start()
			#expect(updater.canCheckForUpdates, "started")
		}
	}

	@Test func aFeedStartsTheUpdater() async throws {
		try await bundle(["SUFeedURL": Self.feed, "SUPublicEDKey": Self.key]) {
			let updater = try started(Updater(bundle: $0))
			#expect(updater.state == .noUpdate)
			#expect(updater.canCheckForUpdates, "Check for Updates… can run")
		}
	}

	@Test func aKeySparkleRefusesLeavesUpdatesUnavailable() async throws {
		try await bundle(["SUFeedURL": Self.feed, "SUPublicEDKey": "not a key"]) {
			let updater = try started(Updater(bundle: $0))
			#expect(updater.state == .unavailable)
			#expect(!updater.canCheckForUpdates)
		}
	}

	@Test(arguments: ["https://[", "appcast.xml", "file:///tmp/appcast.xml", "ftp://127.0.0.1/appcast.xml", "https://"])
	func aFeedThatIsNoHTTPURLWithAHostLeavesUpdatesUnavailable(_ feed: String) async throws {
		// Astra, review round 1: Sparkle took `https://[` and then never checked, while the app said nothing was wrong.
		try await bundle(["SUFeedURL": feed, "SUPublicEDKey": Self.key]) {
			let updater = try started(Updater(bundle: $0))
			#expect(updater.state == .unavailable)
			#expect(!updater.canCheckForUpdates)
		}
	}

	@Test func theFeedIsTheBundlesNotOneInTheUserDefaults() async throws {
		// Astra, review round 1: Sparkle reads a feed left in the user defaults before the Info.plist's.
		try await bundle(["SUFeedURL": Self.feed, "SUPublicEDKey": Self.key]) { bundle in
			let defaults = try #require(UserDefaults(suiteName: bundle.object(forInfoDictionaryKey: "SUDefaultsDomain") as? String))
			defaults.set("http://127.0.0.1:9/old-appcast.xml", forKey: "SUFeedURL")
			let updater = try started(Updater(bundle: bundle))
			#expect(updater.sparkle.feedURL?.absoluteString == Self.feed)
		}
	}

	@Test func restartToUpdateRunsTheInstallBlockAgainAfterACancelledTermination() async throws {
		try await bundle(["SUFeedURL": Self.feed, "SUPublicEDKey": Self.key]) {
			let updater = try started(Updater(bundle: $0))
			var installs = 0
			updater.restartToUpdate()
			try waits(updater) { installs += 1 }
			#expect(installs == 0, "nothing installs before the person asks")
			updater.restartToUpdate()
			#expect(installs == 1, "Restart to Update installs")
			// Astra, review round 1: Sparkle allows another try after a termination the app cancelled.
			updater.restartToUpdate()
			#expect(installs == 2, "and again")
		}
	}

	@Test func sparkleDeliversItsEventsToTheUpdater() async throws {
		// Opus, review round 1: the other tests call the delegate themselves; here Sparkle calls it, ending a check that
		// cannot reach the feed while an update waits.
		try await bundle(["SUFeedURL": Self.feed, "SUPublicEDKey": Self.key]) {
			let updater = try started(Updater(bundle: $0))
			try waits(updater) {}
			updater.sparkle.checkForUpdatesInBackground()
			try await until("the check failed") { updater.canCheckForUpdates }
			#expect(updater.state == .noUpdate, "Sparkle's abort reached the updater")
		}
	}

	@Test func theStateFollowsEachUpdaterEvent() async throws {
		try await bundle(["SUFeedURL": Self.feed, "SUPublicEDKey": Self.key]) {
			let updater = try started(Updater(bundle: $0))
			#expect(updater.state == .noUpdate && updater.canCheckForUpdates, "started")

			updater.sparkle.checkForUpdatesInBackground()
			#expect(!updater.canCheckForUpdates, "a check under way")
			try await until("the check failed") { updater.canCheckForUpdates }

			var installs = 0
			try waits(updater) { installs += 1 }
			#expect(updater.state == .ready, "an update waits")

			updater.delegate.updater(updater.sparkle, didAbortWithError: NSError(domain: SUSparkleErrorDomain, code: 1))
			#expect(updater.state == .noUpdate, "the update went with its driver")
			updater.restartToUpdate()
			#expect(installs == 0, "nothing waits to install")
		}
	}

	@Test func eachFixtureKeepsItsOwnDefaultsAndIdentifier() async throws {
		// Astra, review round 2: one shared domain passed every test.
		try await bundle(["SUFeedURL": Self.feed, "SUPublicEDKey": Self.key]) { first in
			try await bundle(["SUFeedURL": Self.feed, "SUPublicEDKey": Self.key]) { second in
				#expect(first.bundleIdentifier != second.bundleIdentifier)
				let domains = [first, second].map { $0.object(forInfoDictionaryKey: "SUDefaultsDomain") as? String }
				#expect(domains[0] != domains[1])
				let updaters = [try started(Updater(bundle: first)), try started(Updater(bundle: second))]
				updaters[0].sparkle.checkForUpdatesInBackground()
				try await until("the first's check failed") { updaters[0].canCheckForUpdates }
				let checked = domains.map { UserDefaults(suiteName: $0)?.object(forKey: "SULastCheckTime") != nil }
				#expect(checked == [true, false], "the first's check is in its defaults only")
			}
		}
	}

	@Test func aFixtureLeavesNothingBehind() async throws {
		// Astra, review round 3: without its waits, a fixture's folder came back with Sparkle's defaults in it. Checked
		// here, before the process exits, not after (Astra, review round 4): what makes the folder again is a write of
		// Sparkle's after its removal, and Sparkle writes only from its start's work on the main queue, which this test
		// lets end; the preferences daemon writes nothing for a domain once it is synchronized (measured: a value set,
		// the folder removed, then synchronized, made no folder again, also 2 s later).
		var folder: URL?
		var updater: Updater?
		try await bundle(["SUFeedURL": Self.feed, "SUPublicEDKey": Self.key]) {
			folder = $0.bundleURL.deletingLastPathComponent()
			updater = try started(Updater(bundle: $0))
		}
		let started = try #require(updater)
		// What Sparkle's start does after the fixture ended happens on the main queue's next turns.
		for _ in 0..<3 { await withCheckedContinuation { done in DispatchQueue.main.async { done.resume() } } }
		try await until("Sparkle's start ended") { !started.sparkle.sessionInProgress }
		#expect(!FileManager.default.fileExists(atPath: try #require(folder).path))
	}

	@Test func theAppsInfoPlistHoldsTheDecidedKeysAndLeavesTheSignedFeedsFailureExpirationAtSparklesDefault() throws {
		let url = URL(filePath: #filePath).deletingLastPathComponent().appending(path: "../../../App/Info.plist")
		let info = try #require(
			try PropertyListSerialization.propertyList(from: Data(contentsOf: url), format: nil) as? [String: Any])
		#expect(info["SUFeedURL"] as? String == "$(PI_FEED_URL)")
		#expect(info["SUPublicEDKey"] as? String == "$(PI_SPARKLE_PUBLIC_KEY)")
		#expect(info["SUScheduledCheckInterval"] as? Int == 14400)
		for key in ["SUEnableAutomaticChecks", "SUAutomaticallyUpdate", "SUVerifyUpdateBeforeExtraction", "SURequireSignedFeed"] {
			#expect(info[key] as? Bool == true, "\(key)")
		}
		// Owner, 2026-12-08: Sparkle's default (20 days), so a channel that lost its key can still update; setting it
		// is a decision, not an edit.
		#expect(info["SUSignedFeedFailureExpirationInterval"] == nil, "the signed feed's failure expiration is Sparkle's")
	}
}

/// An update of `version` as Sparkle hands one across processes (SUAppcastItem's secure coding): besides the empty
/// item, the one way to make an item with a version that is not deprecated.
@MainActor func update(_ version: String) throws -> SUAppcastItem {
	NSKeyedArchiver.setClassName("SUAppcastItem", for: ArchivedUpdate.self)
	let data = try NSKeyedArchiver.archivedData(withRootObject: ArchivedUpdate(version: version), requiringSecureCoding: false)
	return try #require(try NSKeyedUnarchiver.unarchivedObject(ofClass: SUAppcastItem.self, from: data))
}

/// The fields of an update Sparkle needs to decode one (SUAppcastItem.m, `initWithCoder:`).
@objc(PiKitTestsArchivedUpdate) private final class ArchivedUpdate: NSObject, NSCoding {
	let version: String

	init(version: String) {
		self.version = version
	}

	required init?(coder: NSCoder) { nil }

	func encode(with coder: NSCoder) {
		coder.encode(version, forKey: "versionString")
		coder.encode([String: String](), forKey: "propertiesDictionary")
		coder.encode(URL(string: "https://dl.earendil.com/pi-mac-dev/test/Pi.dmg")!, forKey: "fileURL")
		coder.encode("application", forKey: "SUAppcastItemInstallationType")
	}
}

/// The question the reminder asks, answered by the test: at once with `answer`, else when the test calls `answer(_:)`;
/// a withdrawal answers Later, unless `withdrawalAnswers` is off (a question whose answer comes after all).
@MainActor final class TestQuestion: ReminderQuestion {
	var answer: ReminderAnswer?
	var withdrawalAnswers = true
	private(set) var asked = 0
	private(set) var withdrawn = 0
	/// The questions asked and not answered yet.
	private var open: [@MainActor (ReminderAnswer) -> Void] = []

	init(answer: ReminderAnswer? = nil) {
		self.answer = answer
	}

	func ask(_ answered: @escaping @MainActor (ReminderAnswer) -> Void) {
		asked += 1
		if let answer { answered(answer) } else { open.append(answered) }
	}

	func withdraw() {
		withdrawn += 1
		if withdrawalAnswers { answer(.later) }
	}

	/// Answers the questions asked and not answered yet.
	func answer(_ answer: ReminderAnswer) {
		let questions = open
		open = []
		for answered in questions { answered(answer) }
	}
}

/// Pi's activation as the test makes it: active or not, activated and left when the test says.
@MainActor final class TestActivation: Activation {
	private(set) var isActive: Bool
	private var waiting: [(id: UUID, activated: CheckedContinuation<Void, any Error>)] = []
	/// How many wait for Pi to become active.
	var waits: Int { waiting.count }

	init(active: Bool) {
		isActive = active
	}

	func activated() async throws {
		let id = UUID()
		try await withTaskCancellationHandler {
			try await withCheckedThrowingContinuation { waiting.append((id, $0)) }
		} onCancel: {
			Task { @MainActor in self.cancel(id) }
		}
	}

	/// Makes Pi the active app.
	func activate() {
		isActive = true
		let activated = waiting
		waiting = []
		for wait in activated { wait.activated.resume() }
	}

	/// Makes another app the active one.
	func deactivate() {
		isActive = false
	}

	private func cancel(_ id: UUID) {
		guard let index = waiting.firstIndex(where: { $0.id == id }) else { return }
		waiting.remove(at: index).activated.resume(throwing: CancellationError())
	}
}

/// The reminder after an update waited a week (Sparkle's impatient interval), on a clock the test moves, with the
/// answers the test gives, asked once Pi is the active app.
@Suite(.serialized, .timeLimit(.minutes(1))) @MainActor struct UpdaterReminderTests {
	private let clock = ManualClock()
	private static let week = Duration.seconds(7 * 24 * 60 * 60)

	/// An updater of a bundle as UpdaterTests makes them, with `info` over its Info.plist, asked through `question` once
	/// `activation` says Pi is active, given to `body`.
	private func updater(
		_ question: TestQuestion, info: [String: Any] = [:], activation: TestActivation = TestActivation(active: true),
		_ body: (Updater) async throws -> Void
	) async throws {
		let plist: [String: Any] = [
			"SUFeedURL": "http://127.0.0.1:9/appcast.xml", "SUPublicEDKey": Data(repeating: 7, count: 32).base64EncodedString(),
		].merging(info) { $1 }
		try await bundle(plist) {
			try await body(try started(Updater(bundle: $0, clock: clock, question: question, activation: activation)))
		}
	}

	/// Has Sparkle say that the update of `version` waits.
	private func ready(_ updater: Updater, _ version: String = "2", _ install: @escaping () -> Void = {}) throws {
		_ = updater.delegate.updater(
			updater.sparkle, willInstallUpdateOnQuit: try update(version), immediateInstallationBlock: install)
	}

	/// Has Sparkle say that the update driver ended with an error.
	private func abort(_ updater: Updater) {
		updater.delegate.updater(updater.sparkle, didAbortWithError: NSError(domain: SUSparkleErrorDomain, code: 1))
	}

	/// Waits until `reminder` ended.
	private func ended(_ reminder: Task<Void, Never>?) async throws {
		let ending = Task { await reminder?.value }
		var done = false
		Task { await ending.value; done = true }
		try await until("the reminder ended") { done }
	}

	/// Has Sparkle say that the update of `version` waits, and waits until its reminder sleeps.
	private func waits(
		_ updater: Updater, _ version: String = "2", _ install: @escaping () -> Void = {}
	) async throws {
		try ready(updater, version, install)
		try await until("the reminder sleeps") { clock.sleeping == 1 }
	}

	@Test func aWaitingUpdateIsAskedAboutOnceAWeekHasPassed() async throws {
		let question = TestQuestion(answer: .later)
		try await updater(question) { updater in
			try await waits(updater)
			clock.advance(by: Self.week - .seconds(1))
			#expect(clock.sleeping == 1, "not before the week")
			clock.advance(by: .seconds(1))
			try await until("asked") { question.asked == 1 }
		}
	}

	@Test func theWeekCountsFromTheReadyEvent() async throws {
		// Astra, review round 2: the week counted from when the reminder's task first ran, so a week that passed
		// before (the Mac asleep) counted for nothing.
		let question = TestQuestion(answer: .later)
		try await updater(question) { updater in
			try ready(updater)
			clock.advance(by: Self.week)
			try await until("asked") { question.asked == 1 }
		}
	}

	@Test func theWaitIsSparklesImpatientInterval() async throws {
		// Astra, review round 2: a week written out passed every other test.
		let question = TestQuestion(answer: .later)
		try await updater(question, info: ["SUScheduledImpatientCheckInterval": 2 * 24 * 60 * 60]) { updater in
			try await waits(updater)
			clock.advance(by: .seconds(2 * 24 * 60 * 60))
			try await until("asked after two days") { question.asked == 1 }
		}
	}

	@Test func restartToUpdateInTheReminderInstallsAndAsksAgainAWeekLater() async throws {
		// Opus, review round 2: a quit cancelled after Restart to Update leaves the update waiting.
		var installs = 0
		try await updater(TestQuestion(answer: .restart)) { updater in
			try await waits(updater, "2") { installs += 1 }
			clock.advance(by: Self.week)
			try await until("installed, and asking again") { installs == 1 && clock.sleeping == 1 }
			clock.advance(by: Self.week)
			try await until("installed again") { installs == 2 }
		}
	}

	@Test func laterAsksAgainOnlyAfterAnotherWeek() async throws {
		let question = TestQuestion(answer: .later)
		try await updater(question) { updater in
			try await waits(updater)
			clock.advance(by: Self.week)
			try await until("asked, then sleeping again") { question.asked == 1 && clock.sleeping == 1 }
			clock.advance(by: Self.week - .seconds(1))
			#expect(clock.sleeping == 1, "not before another week")
			clock.advance(by: .seconds(1))
			try await until("asked again") { question.asked == 2 }
		}
	}

	@Test func theWeekCountsFromTheFirstUpdateThatWaited() async throws {
		let question = TestQuestion(answer: .later)
		try await updater(question) { updater in
			try await waits(updater)
			clock.advance(by: .seconds(3 * 24 * 60 * 60))
			try ready(updater)
			clock.advance(by: .seconds(4 * 24 * 60 * 60))
			// Opus, review round 2: a second reminder, started by the second update, would ask too, later.
			try await until("asked a week after the first, one reminder left") {
				question.asked == 1 && clock.sleeping == 1
			}
		}
	}

	@Test func anAbortEndsTheAsking() async throws {
		let question = TestQuestion(answer: .later)
		try await updater(question) { updater in
			try await waits(updater)
			abort(updater)
			try await until("the reminder ended") { clock.sleeping == 0 }
			clock.advance(by: Self.week)
			#expect(question.asked == 0)
		}
	}

	@Test func theSameUpdateReadyAgainAfterAnAbortWaitsAgain() async throws {
		// Sparkle downloads an update again after its install failed: it waits anew, with its own week.
		let question = TestQuestion(answer: .later)
		try await updater(question) { updater in
			try await waits(updater, "2")
			abort(updater)
			try await until("the reminder ended") { clock.sleeping == 0 }
			try await waits(updater, "2")
			#expect(updater.state == .ready)
		}
	}

	@Test func anAbortJustAsTheWeekEndsAsksNothing() async throws {
		let question = TestQuestion(answer: .later)
		try await updater(question) { updater in
			try await waits(updater)
			let reminder = updater.reminder
			// The clock wakes the reminder, and the update goes before its task runs.
			clock.advance(by: Self.week)
			abort(updater)
			try await ended(reminder)
			#expect(question.asked == 0)
		}
	}

	@Test func anAbortWhileAskedWithdrawsTheQuestion() async throws {
		let question = TestQuestion()
		try await updater(question) { updater in
			try await waits(updater)
			let reminder = updater.reminder
			clock.advance(by: Self.week)
			try await until("asked") { question.asked == 1 }
			abort(updater)
			#expect(question.withdrawn == 1)
			try await ended(reminder)
		}
	}

	@Test func anAnswerToAQuestionWhoseUpdateWentInstallsNoOtherUpdate() async throws {
		// Astra, review round 2: update A's question open, A gone, update B ready, and A's answer installed B.
		let question = TestQuestion()
		question.withdrawalAnswers = false
		var installs = 0
		try await updater(question) { updater in
			try await waits(updater)
			let first = updater.reminder
			clock.advance(by: Self.week)
			try await until("asked") { question.asked == 1 }
			abort(updater)
			try await waits(updater, "3") { installs += 1 }
			question.answer(.restart)
			try await ended(first)
			#expect(installs == 0, "the second update is not installed")
			#expect(clock.sleeping == 1, "its own reminder waits")
		}
	}

	@Test func theQuestionWaitsUntilPiIsTheActiveApp() async throws {
		// Owner, 2026-12-08: never over another app's windows.
		let question = TestQuestion(answer: .later)
		let activation = TestActivation(active: false)
		try await updater(question, activation: activation) { updater in
			try await waits(updater)
			clock.advance(by: Self.week)
			try await until("waiting for Pi") { activation.waits == 1 }
			#expect(question.asked == 0, "not while another app is active")
			activation.activate()
			try await until("asked once Pi is active") { question.asked == 1 }
		}
	}

	@Test func laterCountsTheNextWeekFromTheAnswer() async throws {
		let question = TestQuestion(answer: .later)
		let activation = TestActivation(active: false)
		try await updater(question, activation: activation) { updater in
			try await waits(updater)
			clock.advance(by: Self.week)
			try await until("waiting for Pi") { activation.waits == 1 }
			clock.advance(by: .seconds(3 * 24 * 60 * 60))
			activation.activate()
			try await until("asked, then sleeping again") { question.asked == 1 && clock.sleeping == 1 }
			clock.advance(by: Self.week - .seconds(1))
			#expect(clock.sleeping == 1, "a week from the answer, not from the week before")
			clock.advance(by: .seconds(1))
			try await until("asked again") { question.asked == 2 }
		}
	}

	@Test func anAbortWhileWaitingForPiCancelsTheQuestion() async throws {
		let question = TestQuestion(answer: .later)
		let activation = TestActivation(active: false)
		try await updater(question, activation: activation) { updater in
			try await waits(updater)
			let reminder = updater.reminder
			clock.advance(by: Self.week)
			try await until("waiting for Pi") { activation.waits == 1 }
			abort(updater)
			try await ended(reminder)
			activation.activate()
			#expect(question.asked == 0)
		}
	}

	@Test func anUpdateReplacedWhileWaitingForPiIsAskedAboutAfterItsOwnWeek() async throws {
		let question = TestQuestion(answer: .later)
		let activation = TestActivation(active: false)
		try await updater(question, activation: activation) { updater in
			try await waits(updater)
			let first = updater.reminder
			clock.advance(by: Self.week)
			try await until("waiting for Pi") { activation.waits == 1 }
			abort(updater)
			try await waits(updater, "3")
			try await ended(first)
			activation.activate()
			#expect(question.asked == 0, "the first update's question is gone")
			clock.advance(by: Self.week)
			try await until("the second update asked about after its week") { question.asked == 1 }
		}
	}

	@Test func piLeftAgainBeforeTheQuestionIsAskedWaitsAgain() async throws {
		// Astra, review round 3: activated, then another app active, before the reminder's task ran.
		let question = TestQuestion(answer: .later)
		let activation = TestActivation(active: false)
		try await updater(question, activation: activation) { updater in
			try await waits(updater)
			clock.advance(by: Self.week)
			try await until("waiting for Pi") { activation.waits == 1 }
			activation.activate()
			activation.deactivate()
			try await until("waiting for Pi again") { activation.waits == 1 }
			#expect(question.asked == 0, "not while another app is active")
			activation.activate()
			try await until("asked once Pi is active") { question.asked == 1 }
		}
	}

	@Test func anotherUpdateReplacesTheWaitingOneAndItsQuestion() async throws {
		// Astra and Opus, review round 3: a different update, with no abort before it, while the question is open.
		let question = TestQuestion()
		question.withdrawalAnswers = false
		var installs: [String] = []
		try await updater(question) { updater in
			try await waits(updater, "2") { installs.append("2") }
			let first = updater.reminder
			clock.advance(by: Self.week)
			try await until("asked") { question.asked == 1 }
			try ready(updater, "3") { installs.append("3") }
			#expect(question.withdrawn == 1, "the first update's question is taken back")
			question.answer(.restart)
			try await ended(first)
			#expect(installs.isEmpty, "its answer installs nothing")
			try await until("the second update's reminder waits") { clock.sleeping == 1 }
			clock.advance(by: Self.week - .seconds(1))
			#expect(clock.sleeping == 1, "its own week")
			clock.advance(by: .seconds(1))
			try await until("asked about the second") { question.asked == 2 }
		}
	}

	@Test func laterCountsFromTheAnswerNotFromTheQuestion() async throws {
		// Astra, review round 3: three days with the question open.
		let question = TestQuestion()
		try await updater(question) { updater in
			try await waits(updater)
			clock.advance(by: Self.week)
			try await until("asked") { question.asked == 1 }
			clock.advance(by: .seconds(3 * 24 * 60 * 60))
			question.answer(.later)
			try await until("sleeping again") { clock.sleeping == 1 }
			clock.advance(by: Self.week - .seconds(1))
			#expect(clock.sleeping == 1, "a week from the answer")
			clock.advance(by: .seconds(1))
			try await until("asked again") { question.asked == 2 }
		}
	}

	@Test func laterCountsFromTheAnswerNotFromWhenTheReminderRuns() async throws {
		// Astra, review round 3: a week that passed between the answer and the reminder's next turn counts.
		let question = TestQuestion()
		try await updater(question) { updater in
			try await waits(updater)
			clock.advance(by: Self.week)
			try await until("asked") { question.asked == 1 }
			question.answer(.later)
			clock.advance(by: Self.week)
			try await until("asked again") { question.asked == 2 }
		}
	}
}
