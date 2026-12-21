// Sign In to Radius… (BrowserSignIn.swift), through a stand-in default Pi (TestPi.swift) answering `radius-login` as
// Pi Roam does: the browser's way gives Radius's authorize address, which goes to the opener (the person's browser in
// the app) and no alert; a default Pi not running, starting, too old for the browser's way (refusing it, or answering
// with a device code) opens nothing and shows the alert saying why.

import AppKit
import Testing

@testable import PiKit

@Suite(.timeLimit(.minutes(1))) @MainActor struct BrowserSignInTests {
	/// What a sign-in opened and the alerts it showed, by their texts.
	private final class Seen {
		var opened: [URL] = []
		var alerts: [String] = []
	}

	/// Starts the sign-in of the default Pi `pi`: what it opened and showed.
	private static func signIn(_ pi: TestPi) async -> Seen {
		let seen = Seen()
		let browser = BrowserSignIn(
			open: { seen.opened.append($0) }, show: { seen.alerts.append("\($0.messageText): \($0.informativeText)") })
		await browser.start(RadiusSignIn(channel: CommandChannel(dataDirectory: pi.dataDirectory)))
		return seen
	}

	@Test func theDefaultPisBrowserSignInOpensRadiussAuthorizeAddressInTheBrowser() async throws {
		let pi = try TestPi()
		defer { pi.close() }
		pi.answer(
			"radius-login",
			with: TestPi.answered(
				#"{"status":"signingIn","way":"browser","url":"https://radius.pi.dev/oauth/authorize?state=s","#
					+ #""server":null,"settings":"/at/w/p/t/radius/settings"}"#))
		let seen = await Self.signIn(pi)
		#expect(seen.opened == [URL(string: "https://radius.pi.dev/oauth/authorize?state=s")!])
		#expect(seen.alerts.isEmpty)
		#expect(pi.channel.requests == [#"{"args":{"way":"browser"},"kind":"command","name":"radius-login"}"#])
	}

	@Test func aSignInThatCouldNotStartOpensNothingAndSaysWhy() async throws {
		let pi = try TestPi()
		defer { pi.close() }
		let tooOld =
			"Couldn't Sign In to Radius: This Pi can't sign in to Radius in the browser. Update it, then try again."
		pi.answer(
			"radius-login",
			with: TestPi.answered(#"{"status":"signingIn","code":"ABCD","uri":"https://radius.pi.dev/device"}"#))
		#expect(await Self.signIn(pi).alerts == [tooOld], "a device code")
		pi.answer("radius-login", with: #"{"kind":"failed","error":"invalid args"}"#)
		#expect(await Self.signIn(pi).alerts == [tooOld], "the browser's way refused")
		pi.answer("radius-login", with: nil)
		#expect(await Self.signIn(pi).alerts == [tooOld], "no radius-login at all")
		pi.answerStarting(true)
		#expect(
			await Self.signIn(pi).alerts == ["Couldn't Sign In to Radius: Pi is starting. Try again in a moment."])
		pi.stop()
		let stopped = await Self.signIn(pi)
		#expect(stopped.alerts == ["Couldn't Sign In to Radius: Pi isn't running. Start it, then try again."])
		#expect(stopped.opened.isEmpty)
	}
}
