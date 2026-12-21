// The app's updater (Updater.swift), the Sparkle adapter, on bundles of the test's own (UpdaterBundle.swift); its
// reminder on a clock the test moves, with a question and an activation the test answers. What each event decides is
// UpdateMachineTests'. Not pinned: the gentle reminders, which Sparkle's standard driver shows only from an appcast.

import Foundation
import Sparkle
import Testing

@testable import PiKit

/// Has Sparkle say that the update of `version` waits, with `install` as its install block; the updater takes it over.
@MainActor func ready(_ updater: Updater, _ version: String = "2", _ install: @escaping () -> Void = {}) throws {
	let taken = updater.delegate.updater(
		updater.sparkle, willInstallUpdateOnQuit: try update(version), immediateInstallationBlock: install)
	#expect(taken, "the app offers the update itself")
}

/// `updater`, started as the app starts it once it stays where it is.
@MainActor func started(_ updater: Updater?) throws -> Updater {
	let updater = try #require(updater)
	updater.start()
	return updater
}

// A test's wait has no deadline of its own: the suite's time limit bounds it.
@Suite(.serialized, .timeLimit(.minutes(1))) @MainActor struct UpdaterTests {
	@Test(arguments: [nil, ""]) func noFeedMeansNoUpdater(_ feed: String?) async throws {
		try await withUpdaterBundle(
			feed.map { ["SUFeedURL": $0, "SUPublicEDKey": UpdaterInfo.key] } ?? ["SUPublicEDKey": UpdaterInfo.key]
		) {
			#expect(Updater(bundle: $0) == nil)
		}
	}

	@Test func anUpdaterStartsOnlyWhenTheAppStartsIt() async throws {
		// Started at once, it would check from the disk image before the move.
		try await withUpdaterBundle(UpdaterInfo.startable) {
			let updater = try #require(Updater(bundle: $0))
			#expect(!updater.canCheckForUpdates, "not started")
			updater.start()
			#expect(updater.canCheckForUpdates, "started")
		}
	}

	@Test func aKeySparkleRefusesLeavesUpdatesUnavailable() async throws {
		try await withUpdaterBundle(["SUFeedURL": UpdaterInfo.feed, "SUPublicEDKey": "not a key"]) {
			let updater = try started(Updater(bundle: $0))
			#expect(updater.state == .unavailable)
			#expect(!updater.canCheckForUpdates)
		}
	}

	@Test(arguments: ["https://[", "appcast.xml", "file:///tmp/appcast.xml", "ftp://127.0.0.1/appcast.xml", "https://"])
	func aFeedThatIsNoHTTPURLWithAHostLeavesUpdatesUnavailable(_ feed: String) async throws {
		// Sparkle takes `https://[` and then never checks, while the app would say nothing was wrong.
		try await withUpdaterBundle(["SUFeedURL": feed, "SUPublicEDKey": UpdaterInfo.key]) {
			let updater = try started(Updater(bundle: $0))
			#expect(updater.state == .unavailable)
			#expect(!updater.canCheckForUpdates)
		}
	}

	@Test func theFeedIsTheBundlesNotOneInTheUserDefaults() async throws {
		// Sparkle reads a feed left in the user defaults before the Info.plist's.
		try await withUpdaterBundle(UpdaterInfo.startable) { bundle in
			let defaults = try #require(
				UserDefaults(suiteName: bundle.object(forInfoDictionaryKey: "SUDefaultsDomain") as? String))
			defaults.set("http://127.0.0.1:9/old-appcast.xml", forKey: "SUFeedURL")
			let updater = try started(Updater(bundle: bundle))
			#expect(updater.sparkle.feedURL?.absoluteString == UpdaterInfo.feed)
		}
	}

	@Test func restartToUpdateRunsTheInstallBlockAgainAfterACancelledTermination() async throws {
		try await withUpdaterBundle(UpdaterInfo.startable) {
			let updater = try started(Updater(bundle: $0))
			var installs = 0
			updater.restartToUpdate()
			try ready(updater) { installs += 1 }
			#expect(installs == 0, "nothing installs before the person asks")
			updater.restartToUpdate()
			#expect(installs == 1, "Restart to Update installs")
			// Sparkle allows another try after a termination the app cancelled.
			updater.restartToUpdate()
			#expect(installs == 2, "and again")
		}
	}

	@Test func sparkleDeliversItsEventsToTheUpdater() async throws {
		// The other tests call the delegate themselves; here Sparkle calls it, ending a check
		// that cannot reach the feed while an update waits.
		try await withUpdaterBundle(UpdaterInfo.startable) {
			let updater = try started(Updater(bundle: $0))
			try ready(updater)
			updater.sparkle.checkForUpdatesInBackground()
			try await until("the check failed") { updater.canCheckForUpdates }
			#expect(updater.state == .noUpdate, "Sparkle's abort reached the updater")
		}
	}

	@Test func theStateFollowsEachUpdaterEvent() async throws {
		try await withUpdaterBundle(UpdaterInfo.startable) {
			let updater = try started(Updater(bundle: $0))
			#expect(updater.state == .noUpdate && updater.canCheckForUpdates, "started")

			updater.sparkle.checkForUpdatesInBackground()
			#expect(!updater.canCheckForUpdates, "a check under way")
			try await until("the check failed") { updater.canCheckForUpdates }

			var installs = 0
			try ready(updater) { installs += 1 }
			#expect(updater.state == .ready, "an update waits")

			updater.delegate.updater(updater.sparkle, didAbortWithError: NSError(domain: SUSparkleErrorDomain, code: 1))
			#expect(updater.state == .noUpdate, "the update went with its driver")
			updater.restartToUpdate()
			#expect(installs == 0, "nothing waits to install")
		}
	}

	@Test func theAppsInfoPlistHoldsTheDecidedKeysAndLeavesTheSignedFeedsFailureExpirationAtSparklesDefault() throws {
		let url = Checkout.appFolder.appending(path: "App/Info.plist")
		let info = try #require(
			try PropertyListSerialization.propertyList(from: Data(contentsOf: url), format: nil) as? [String: Any])
		#expect(info["SUFeedURL"] as? String == "$(PI_FEED_URL)")
		#expect(info["SUPublicEDKey"] as? String == "$(PI_SPARKLE_PUBLIC_KEY)")
		#expect(info["SUScheduledCheckInterval"] as? Int == 14400)
		for key in [
			"SUEnableAutomaticChecks", "SUAutomaticallyUpdate", "SUVerifyUpdateBeforeExtraction", "SURequireSignedFeed",
		] {
			#expect(info[key] as? Bool == true, "\(key)")
		}
		// Owner, 2026-12-08: Sparkle's default (20 days), so a channel that lost its key can still update; setting it
		// is a decision, not an edit.
		#expect(
			info["SUSignedFeedFailureExpirationInterval"] == nil, "the signed feed's failure expiration is Sparkle's")
	}
}

/// An update of `version` as Sparkle hands one across processes (SUAppcastItem's secure coding): besides the empty
/// item, the one way to make an item with a version that is not deprecated.
@MainActor func update(_ version: String) throws -> SUAppcastItem {
	NSKeyedArchiver.setClassName("SUAppcastItem", for: ArchivedUpdate.self)
	let data = try NSKeyedArchiver.archivedData(
		withRootObject: ArchivedUpdate(version: version), requiringSecureCoding: false)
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
		coder.encode(URL(string: "https://dl.earendil.com/pi-roam-mac-dev/test/Pi-Roam-Dev.dmg")!, forKey: "fileURL")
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

	/// An updater of a bundle as UpdaterTests makes them, with `info` over its Info.plist, asked through `question`
	/// once `activation` says Pi is active, given to `body`.
	private func updater(
		_ question: TestQuestion, info: [String: Any] = [:], activation: TestActivation = TestActivation(active: true),
		_ body: (Updater) async throws -> Void
	) async throws {
		try await withUpdaterBundle(UpdaterInfo.startable.merging(info) { $1 }) {
			try await body(try started(Updater(bundle: $0, clock: clock, question: question, activation: activation)))
		}
	}

	/// Has Sparkle say that the update driver ended with an error.
	private func abort(_ updater: Updater) {
		updater.delegate.updater(updater.sparkle, didAbortWithError: NSError(domain: SUSparkleErrorDomain, code: 1))
	}

	/// Waits until `reminder` ended.
	private func ended(_ reminder: Task<Void, Never>?) async throws {
		let ending = Task { await reminder?.value }
		var done = false
		Task {
			await ending.value
			done = true
		}
		try await until("the reminder ended") { done }
	}

	/// Has Sparkle say that the update of `version` waits, and waits until its reminder sleeps.
	private func waits(
		_ updater: Updater, _ version: String = "2", _ install: @escaping () -> Void = {}
	) async throws {
		try ready(updater, version, install)
		try await until("the reminder sleeps") { clock.sleeping == 1 }
	}

	@Test func aWaitingUpdateIsAskedAboutOnceAWeekHasPassedAlsoWhenSparkleSaysItAgain() async throws {
		let question = TestQuestion(answer: .later)
		try await updater(question) { updater in
			try await waits(updater)
			clock.advance(by: .seconds(3 * 24 * 60 * 60))
			// The same update again (Sparkle hands it with a new install block): its week counts from the first.
			try ready(updater)
			clock.advance(by: Self.week - .seconds(3 * 24 * 60 * 60 + 1))
			#expect(clock.sleeping == 1, "not before the week, one reminder")
			clock.advance(by: .seconds(1))
			try await until("asked") { question.asked == 1 }
		}
	}

	@Test func theWeekCountsFromTheReadyEvent() async throws {
		// Counted from when the reminder's task first ran, a week that passed before (the Mac asleep) would count for
		// nothing.
		let question = TestQuestion(answer: .later)
		try await updater(question) { updater in
			try ready(updater)
			clock.advance(by: Self.week)
			try await until("asked") { question.asked == 1 }
		}
	}

	@Test func theWaitIsSparklesImpatientInterval() async throws {
		// A week written out would pass every other test.
		let question = TestQuestion(answer: .later)
		try await updater(question, info: ["SUScheduledImpatientCheckInterval": 2 * 24 * 60 * 60]) { updater in
			try await waits(updater)
			clock.advance(by: .seconds(2 * 24 * 60 * 60))
			try await until("asked after two days") { question.asked == 1 }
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
		// Activated, then another app active, before the reminder's task ran.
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
		// A different update, with no abort before it, while the question is open.
		let question = TestQuestion()
		question.withdrawalAnswers = false
		var installs: [String] = []
		try await updater(question) { updater in
			try await waits(updater, "2") { installs.append("2") }
			clock.advance(by: Self.week)
			try await until("asked") { question.asked == 1 }
			try ready(updater, "3") { installs.append("3") }
			#expect(question.withdrawn == 1, "the first update's question is taken back")
			question.answer(.restart)
			#expect(installs.isEmpty, "its answer installs nothing")
			try await until("the second update's reminder waits") { clock.sleeping == 1 }
			clock.advance(by: Self.week - .seconds(1))
			#expect(clock.sleeping == 1, "its own week")
			clock.advance(by: .seconds(1))
			try await until("asked about the second") { question.asked == 2 }
		}
	}

	@Test func laterCountsFromTheAnswerNotFromTheQuestion() async throws {
		// Three days with the question open.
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

	@Test func `the next reminder counts from the answer, also when the install takes time`() async throws {
		// The install block moves the clock on: the next reminder's time was taken from the answer, before it ran.
		let question = TestQuestion(answer: .restart)
		let installTime = Duration.seconds(3 * 24 * 60 * 60)
		var installs = 0
		try await updater(question) { updater in
			try await waits(updater) {
				installs += 1
				clock.advance(by: installTime)
			}
			clock.advance(by: Self.week)
			try await until("installed, and the next reminder sleeps") { installs == 1 && clock.sleeping == 1 }
			clock.advance(by: Self.week - installTime - .seconds(1))
			#expect(clock.sleeping == 1, "not before a week from the answer")
			clock.advance(by: .seconds(1))
			try await until("asked again a week after the answer") { question.asked == 2 }
		}
	}

	@Test func `an abort the install sets off leaves no reminder`() async throws {
		let question = TestQuestion(answer: .restart)
		var installs = 0
		try await updater(question) { updater in
			try await waits(updater) { [weak updater] in
				installs += 1
				if let updater { abort(updater) }
			}
			clock.advance(by: Self.week)
			try await until("installed") { installs == 1 }
			#expect(updater.state == .noUpdate)
			#expect(updater.reminder == nil, "no reminder after the abort")
			try await until("no reminder sleeps") { clock.sleeping == 0 }
		}
	}
}
