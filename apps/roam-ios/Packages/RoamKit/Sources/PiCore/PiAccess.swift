import Foundation
import OSLog

/// How the shell reaches a Pi.
@MainActor
public protocol PiAccess: Sendable {
	/// The identifier of the Pi's website data store, the same at every launch.
	var dataStoreID: UUID { get }
	/// Asks for the Pi, and returns the origin of its page.
	func origin() async throws -> URL
	/// How the Pi's page at `origin` signs in.
	func signIn(on origin: URL) async throws -> PiSignIn
	/// Keeps the access valid while the page runs, until the task is cancelled.
	func keepUp() async
	/// The loss that a navigation of the page on `origin` to `url` shows, if any.
	func loss(at url: URL, from origin: URL) -> PiAccessLoss?
	/// What to tell the person about `error`, which this access threw, or about `PiSignInRefused`.
	func explain(_ error: any Error) -> PiTrouble
}

/// How a Pi's page signs in.
public enum PiSignIn: Sendable {
	/// By posting to this one-time link.
	case link(URL)
	/// With this sign-in token.
	case token(String)
}

/// A navigation that shows the Pi was lost.
public struct PiAccessLoss: Sendable {
	/// The route that the navigation names, if any.
	public let route: String?

	/// A loss after which the page returns to `route`.
	public init(route: String?) { self.route = route }
}

/// Why a Pi's page cannot be shown, in words for the person.
public struct PiTrouble: Equatable, Sendable {
	/// What the person can do about it, other than try again.
	public enum Remedy: Equatable, Sendable {
		case none
		case signIn
		case newLink
	}

	/// What happened, as a title.
	public let title: String
	/// The details.
	public let message: String
	/// What the person can do about it.
	public let remedy: Remedy

	/// A trouble with these words and this remedy.
	public init(title: String, message: String, remedy: Remedy = .none) {
		self.title = title
		self.message = message
		self.remedy = remedy
	}
}

/// The Pi refuses the token, so it needs a new link.
public struct PiSignInRefused: Error {}

/// A Pi's access, in the form that the shared page model asks for.
///
/// A sign-in token goes into `SignInGroup.kept`, where the model finds it for every window of the Pi.
@MainActor
public final class AccessConnection: PiConnection {
	fileprivate let access: any PiAccess
	/// Called after each failure.
	public var onTrouble: (PiTrouble) -> Void = { _ in }

	/// The connection over `access`.
	public init(_ access: any PiAccess) {
		self.access = access
	}

	/// Each try is a request over the network, so the waits grow.
	nonisolated var waiting: PiWait { .backingOff(first: .seconds(2), cap: .seconds(30)) }

	@MainActor func origin() async throws -> URL {
		try await telling {
			let origin = try await access.origin()
			if case .token(let token) = try await access.signIn(on: origin) {
				SignInGroup.kept[access.dataStoreID] = (origin, token)
			}
			return origin
		}
	}

	@MainActor func signInLink(for origin: URL) async throws -> URL {
		try await telling {
			switch try await access.signIn(on: origin) {
			case .link(let link): return link
			// The model already tried the stored token, so the Pi refused it.
			case .token: throw PiSignInRefused()
			}
		}
	}

	nonisolated func keepUp() async { await access.keepUp() }

	@MainActor func loss(at url: URL, from origin: URL) -> PiLoss? {
		access.loss(at: url, from: origin).map { PiLoss(route: $0.route) }
	}

	private func telling(_ ask: () async throws -> URL) async throws -> URL {
		do {
			return try await ask()
		} catch is CancellationError {
			throw CancellationError()
		} catch {
			Logger.window.info("the Pi is not reached: \(error.code, privacy: .public) \(error)")
			onTrouble(access.explain(error))
			throw error
		}
	}
}

extension PageModel {
	/// The model of the page that `connection` reaches.
	///
	/// After the sign-in the page shows `route`, or the Pi's home for `nil`. It talks to the app through `outbox`.
	public convenience init(_ connection: AccessConnection, route: String?, outbox: BridgeOutbox) {
		self.init(
			WindowMachine(route: route), connection: connection, storeID: connection.access.dataStoreID, outbox: outbox)
	}
}

/// The parts of a page that only the Mac's window has.
extension PageView {
	/// Does nothing, because the app gives the page no pointer.
	public func giveAgain() {}
	/// Does nothing, because the app gives the page no pointer.
	public func take(_ answer: PointerAnswer) {}
	/// Does nothing, because the app does not name the capability `fileDrag`.
	public func follow(_ fileDrag: FileDragChange) {}
	/// Does nothing, because the window itself asks the Pi again.
	public func piStoppedAnswering() {}
}
