import Foundation

/// Why something failed, in words for the person.
public enum RemoteFailure: Error, Hashable, Sendable {
	case noNetwork
	case unreachable(host: String)
	/// The host's certificate was refused.
	case untrusted(host: String)
	/// The address is plain http to another device.
	case notEncrypted(host: String)
	/// Radius answered with this status, or with an answer that the app cannot read (0).
	case radiusFailed(status: Int)
	case signedOut
	case signInEnded
	/// Radius does not offer Pi to the account.
	case notEnabled
	case signInDenied
	case codeExpired
	/// The browser's answer could not reach the app.
	case callbackLost
	case cancelled
	case notListed
	case piOffline
	case piUnknown
	/// The Pi's address answered with this status and no view cookie.
	case noCookie(status: Int)
	case notALink
	/// A Pi's address without a sign-in.
	case onlyAnAddress(host: String)
	/// The link leads to localhost, which on a phone is the phone.
	case loopbackLink
	/// The one-time link was used or has expired.
	case linkUsed
	/// The invite was used or is not valid.
	case inviteUsed
	case inviteExpired
	/// The place or the group of the invite is gone.
	case inviteGone
	/// Whoever made the invite may no longer invite.
	case inviterGone
	/// What answered is not Pi Roam.
	case notAPi(host: String)
	/// The Pi refuses the stored sign-in.
	case needsNewLink
	/// The device could not store the sign-in.
	case notKept
}

extension RemoteFailure {
	/// What the app can offer to solve it.
	public enum Remedy: Hashable, Sendable {
		case retry
		case signIn
		/// A new link from the Pi.
		case newLink
		case none
	}

	/// What the app can offer to solve it.
	public var remedy: Remedy {
		switch self {
		case .noNetwork, .unreachable, .radiusFailed, .piOffline, .piUnknown, .noCookie, .cancelled, .notKept: .retry
		case .signedOut, .signInEnded, .signInDenied, .codeExpired, .callbackLost: .signIn
		case .needsNewLink, .linkUsed, .inviteUsed, .inviteExpired, .onlyAnAddress, .notALink, .loopbackLink,
			.notEncrypted:
			.newLink
		case .untrusted, .notEnabled, .notListed, .inviteGone, .inviterGone, .notAPi: .none
		}
	}

	/// What happened, as a title.
	public var title: String {
		switch self {
		case .noNetwork: String(localized: "You're offline", bundle: .module)
		case .unreachable: String(localized: "No answer", bundle: .module)
		case .untrusted: String(localized: "Connection isn't secure", bundle: .module)
		case .notEncrypted: String(localized: "This address isn't encrypted", bundle: .module)
		case .radiusFailed: String(localized: "Radius isn't working", bundle: .module)
		case .signedOut: String(localized: "Signed out of Radius", bundle: .module)
		case .signInEnded: String(localized: "Sign in again", bundle: .module)
		case .notEnabled: String(localized: "No Pi on this account", bundle: .module)
		case .signInDenied: String(localized: "Sign-in declined", bundle: .module)
		case .codeExpired: String(localized: "The code expired", bundle: .module)
		case .callbackLost: String(localized: "Radius couldn't get back to the app", bundle: .module)
		case .cancelled: String(localized: "Cancelled", bundle: .module)
		case .notListed: String(localized: "This Pi isn't in your list", bundle: .module)
		case .piOffline: String(localized: "This Pi is offline", bundle: .module)
		case .piUnknown: String(localized: "Can't tell if this Pi is online", bundle: .module)
		case .noCookie: String(localized: "Couldn't open this Pi", bundle: .module)
		case .notALink: String(localized: "That isn't a Pi link", bundle: .module)
		case .onlyAnAddress: String(localized: "This address needs a sign-in", bundle: .module)
		case .loopbackLink: String(localized: "This link works only on its computer", bundle: .module)
		case .linkUsed, .inviteUsed: String(localized: "This link is used up", bundle: .module)
		case .inviteExpired: String(localized: "This link has expired", bundle: .module)
		case .inviteGone: String(localized: "This invite leads nowhere", bundle: .module)
		case .inviterGone: String(localized: "This invite no longer works", bundle: .module)
		case .notAPi: String(localized: "No Pi there", bundle: .module)
		case .needsNewLink: String(localized: "This Pi needs a new link", bundle: .module)
		case .notKept: String(localized: "Couldn't save the sign-in", bundle: .module)
		}
	}

	/// What the person can do about it.
	public var message: String {
		switch self {
		case .noNetwork: String(localized: "Connect to the internet, then try again.", bundle: .module)
		case .unreachable(let host):
			String(
				localized: "\(host) didn't answer. Check that the Pi is running and reachable from this device.",
				bundle: .module)
		case .untrusted(let host):
			String(localized: "This device doesn't trust the certificate of \(host).", bundle: .module)
		case .notEncrypted(let host):
			String(
				localized:
					"\(host) uses plain http: anyone on the way could read your sessions and take over your sign-in. This app opens a Pi only over https. Give the Pi an https address, or turn on Remote access, then make a new link.",
				bundle: .module)
		case .radiusFailed(let status):
			status == 0
				? String(localized: "Radius gave an answer the app can't read. Try again in a moment.", bundle: .module)
				: String(localized: "Radius answered \(String(status)). Try again in a moment.", bundle: .module)
		case .signedOut: String(localized: "Sign in to open the Pis of your account.", bundle: .module)
		case .signInEnded:
			String(localized: "Radius ended this sign-in. Your Pis are still there.", bundle: .module)
		case .notEnabled:
			String(
				localized: "Radius doesn't offer Pi to this account yet. Pis others share with you still show here.",
				bundle: .module)
		case .signInDenied: String(localized: "Radius didn't approve it. You can try again.", bundle: .module)
		case .codeExpired: String(localized: "Get a new code and approve it within its time.", bundle: .module)
		case .callbackLost: String(localized: "Sign in again, or use a code instead.", bundle: .module)
		case .cancelled: String(localized: "Nothing was changed.", bundle: .module)
		case .notListed:
			String(
				localized: "Your account no longer lists it. It was removed, or its owner stopped sharing it with you.",
				bundle: .module)
		case .piOffline:
			String(
				localized:
					"Start it on its computer, and check that Remote access is on. It opens here once it's back.",
				bundle: .module)
		case .piUnknown: String(localized: "Radius doesn't know right now. Try again in a moment.", bundle: .module)
		case .noCookie(let status):
			String(localized: "Its address at Radius answered \(String(status)). Try again.", bundle: .module)
		case .notALink:
			String(
				localized:
					"Paste a sign-in link or an invite link of a Pi. Both start with https:// and contain a long code.",
				bundle: .module)
		case .onlyAnAddress(let host):
			String(
				localized:
					"\(host) may be a Pi, but its address alone signs no one in. On that Pi, open Your settings, then Sign in another device, and use the link shown there.",
				bundle: .module)
		case .loopbackLink:
			String(
				localized:
					"It starts with localhost, which on this device means this device. Give the Pi a host name under Public address, or turn on Remote access, then make a new link.",
				bundle: .module)
		case .linkUsed:
			String(
				localized:
					"A sign-in link works once, for 10 minutes. Make a new one on the Pi: Your settings, then Sign in another device.",
				bundle: .module)
		case .inviteUsed:
			String(localized: "Someone already used it, or it's incomplete. Ask for a new invite.", bundle: .module)
		case .inviteExpired: String(localized: "Ask whoever sent it for a new one.", bundle: .module)
		case .inviteGone:
			String(localized: "The place or group it adds you to is gone. Ask for a new invite.", bundle: .module)
		case .inviterGone:
			String(
				localized: "Whoever made it can no longer invite people. Ask someone else there for a new link.",
				bundle: .module)
		case .notAPi(let host):
			String(localized: "\(host) answered, but not as a Pi. Check the link.", bundle: .module)
		case .needsNewLink:
			String(
				localized:
					"This device was signed out there. Make a new link on the Pi (Your settings, then Sign in another device) and add it here. The Pi keeps its place in your list.",
				bundle: .module)
		case .notKept: String(localized: "Unlock this device, then try again.", bundle: .module)
		}
	}

	static func of(_ error: any Error, host: String) -> RemoteFailure {
		if let failure = error as? RemoteFailure { return failure }
		if error is CancellationError { return .cancelled }
		if case .refused(let status) = error as? ViewCookie.Failure { return .noCookie(status: status) }
		switch (error as? URLError)?.code {
		case .notConnectedToInternet, .dataNotAllowed, .internationalRoamingOff: return .noNetwork
		case .cancelled: return .cancelled
		case .secureConnectionFailed, .serverCertificateUntrusted, .serverCertificateHasBadDate,
			.serverCertificateNotYetValid, .serverCertificateHasUnknownRoot:
			return .untrusted(host: host)
		case .appTransportSecurityRequiresSecureConnection: return .notEncrypted(host: host)
		default: return .unreachable(host: host)
		}
	}
}
