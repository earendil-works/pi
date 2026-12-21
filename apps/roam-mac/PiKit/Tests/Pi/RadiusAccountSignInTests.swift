// The menu bar item's Radius account (RadiusAccountSignIn.swift) over a stand-in default Pi (TestPi.swift) acting out
// the Radius plugin's sign-in commands as Pi Roam does: a menu opening and the app becoming active read the account;
// its sign-in is the default Pi's in the browser; the sign-out runs only once confirmed; a default Pi that does not
// run, or has no Radius commands (an older Pi Roam), leaves the account unavailable.

import AppKit
import Foundation
import Testing

@testable import PiKit

// In `OnScreen`: it follows the app's activation and every menu's tracking, which a test here posts.
extension OnScreen {
	@Suite @MainActor struct RadiusAccountSignInTests {
		/// The account of `pi` as the default Pi, its sign-out answered `confirmed`.
		private func account(_ pi: TestPi, confirmed: Bool = true) -> RadiusAccountSignIn {
			RadiusAccountSignIn(
				channel: CommandChannel(dataDirectory: pi.dataDirectory), confirmSignOut: { $0(confirmed) })
		}

		@Test func aMenuOpeningAndTheAppBecomingActiveReadTheAccount() async throws {
			let pi = try TestPi()
			defer { pi.close() }
			pi.actAsRadiusPi()
			let radius = account(pi)
			#expect(radius.account == .unknown)
			postNotification(NSMenu.didBeginTrackingNotification, object: NSMenu()).end()
			try await until("read") { radius.account == .signedOut }
			pi.approveRadiusSignIn(organization: "Earendil")
			NotificationCenter.default.post(name: NSApplication.didBecomeActiveNotification, object: NSApp)
			try await until("read again") { radius.account == .signedIn(organization: "Earendil") }
		}

		@Test func itsSignInIsTheDefaultPisInTheBrowser() {
			let channel = CommandChannel(dataDirectory: URL(filePath: "/pis/default"))
			#expect(
				RadiusAccountSignIn(channel: channel, confirmSignOut: { _ in }).signIn == RadiusSignIn(channel: channel)
			)
		}

		@Test func theSignOutRunsOnlyOnceConfirmed() async throws {
			let pi = try TestPi()
			defer { pi.close() }
			pi.actAsRadiusPi()
			pi.approveRadiusSignIn()
			account(pi, confirmed: false).signOut()
			let radius = account(pi)
			radius.signOut()
			try await until("signed out") { radius.account == .signedOut }
			#expect(pi.radiusLogouts == 1, "the one confirmed")
		}

		@Test func aDefaultPiThatDoesNotRunOrHasNoRadiusCommandsLeavesItUnavailable() async throws {
			let pi = try TestPi()
			defer { pi.close() }
			// No Radius plugin: Pi Roam answers `unknown`.
			var radius = account(pi)
			radius.defaultPiCameUp()
			try await until("unavailable") { radius.account == .unavailable }
			pi.stop()
			radius = account(pi)
			radius.defaultPiCameUp()
			try await until("unavailable") { radius.account == .unavailable }
		}
	}
}
