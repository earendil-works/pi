import Foundation

#if os(iOS)
	import UIKit

	/// Keeps `loopback` reachable while the person visits another app during a sign-in.
	///
	/// iOS soon suspends the app, and a suspended listener accepts connections that it cannot answer. So the listener
	/// closes before that. iOS may also close the socket without telling the app, so the app always listens again when
	/// it returns.
	@MainActor
	final class SignInStay {
		private let loopback: OAuthLoopback
		private var observers: [any NSObjectProtocol] = []
		private var time = UIBackgroundTaskIdentifier.invalid
		private var timer: Task<Void, Never>?
		private static let longest = Duration.seconds(20)

		init(_ loopback: OAuthLoopback) {
			self.loopback = loopback
			let center = NotificationCenter.default
			observers = [
				center.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) {
					[weak self] _ in MainActor.assumeIsolated { self?.left() }
				},
				center.addObserver(forName: UIApplication.willEnterForegroundNotification, object: nil, queue: .main) {
					[weak self] _ in MainActor.assumeIsolated { self?.cameBack() }
				},
			]
		}

		func end() {
			for observer in observers { NotificationCenter.default.removeObserver(observer) }
			observers = []
			giveBack()
		}

		private func left() {
			giveBack()
			time = UIApplication.shared.beginBackgroundTask(withName: "Radius sign-in") { [weak self] in
				self?.close()
			}
			timer = Task { [weak self] in
				if (try? await Task.sleep(for: Self.longest)) != nil { self?.close() }
			}
		}

		private func close() {
			loopback.pause()
			giveBack()
		}

		private func cameBack() {
			giveBack()
			Task { [loopback] in await loopback.resume() }
		}

		private func giveBack() {
			timer?.cancel()
			timer = nil
			guard time != .invalid else { return }
			UIApplication.shared.endBackgroundTask(time)
			time = .invalid
		}
	}
#else
	/// A Mac does not suspend the package's tests.
	@MainActor
	struct SignInStay {
		init(_ loopback: OAuthLoopback) {}
		func end() {}
	}
#endif
