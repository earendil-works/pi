#if os(iOS)
	import AuthenticationServices
	import PiCore
	import SwiftUI
	import WebKit

	extension PiLink: Identifiable {
		/// The link itself.
		public var id: Self { self }
	}

	/// A sheet that adds a Pi by a link.
	///
	/// It shows where the link leads, and asks that host nothing before the person agrees.
	public struct AddPiView: View {
		private enum Step: Hashable {
			case scan
			case review(PiLink)
			case name(PiLink, note: String)
			case join(URL)
		}

		private let pis: RemotePis
		private let given: PiLink?
		private let added: (RemotePiID, String?) -> Void
		@Environment(\.dismiss) private var dismiss
		@State private var path: [Step]
		@State private var text = ""
		@State private var failure: RemoteFailure?
		@FocusState private var isTyping: Bool
		@Environment(\.dynamicTypeSize) private var typeSize
		@ScaledMetric(relativeTo: .headline) private var symbolWidth: CGFloat = 28

		/// Adds a Pi to `pis` from `link`, or asks for a link if there is none.
		///
		/// With `scans`, it starts with the camera. When the sheet closes, `added` gets the Pi and the route to open.
		public init(
			pis: RemotePis, link: PiLink? = nil, scans: Bool = false,
			added: @escaping (_ pi: RemotePiID, _ route: String?) -> Void
		) {
			self.pis = pis
			given = link
			self.added = added
			_path = State(initialValue: scans ? [.scan] : [])
		}

		/// The steps of the sheet.
		public var body: some View {
			NavigationStack(path: $path) {
				Group {
					if let given { review(given) } else { entry }
				}
				.navigationDestination(for: Step.self) { step in
					switch step {
					case .scan: ScanView { read($0) }
					case .review(let link): review(link)
					case .name(let link, let note):
						NamePage(pis: pis, link: link, name: note, done: done)
					case .join(let url): JoinPage(pis: pis, url: url, done: done)
					}
				}
			}
			.tint(.link)
		}

		private var close: some ToolbarContent {
			ToolbarItem(placement: .cancellationAction) { Button(role: .close) { dismiss() } }
		}

		private func done(_ pi: RemotePiID, _ route: String) {
			added(pi, route == "/" ? nil : route)
			dismiss()
		}

		private func review(_ link: PiLink) -> some View {
			ReviewPage(pis: pis, link: link, done: done, other: given == nil ? { path = [] } : nil) {
				path.append(.name(link, note: $0))
			} joins: {
				path.append(.join($0))
			}
			.toolbar { if given != nil { close } }
		}

		private func read(_ text: String) {
			do {
				let link = try PiLink(text, configuration: pis.configuration)
				failure = nil
				isTyping = false
				path = [.review(link)]
			} catch {
				failure = error
				path = []
			}
		}

		private var entry: some View {
			ScrollView {
				VStack(alignment: .leading, spacing: 16) {
					if let failure { Note(failure).transition(.opacity) }
					TextField(text: $text, axis: .vertical) {
						Text(verbatim: "https://…")
					}
					.lineLimit(1...4)
					.keyboardType(.URL)
					.textContentType(.URL)
					.textInputAutocapitalization(.never)
					.autocorrectionDisabled()
					.focused($isTyping)
					.submitLabel(.continue)
					.onChange(of: text) {
						// Return adds a line in a text field that grows, so the app reads the link instead.
						guard text.contains("\n") else { return }
						text.replace("\n", with: "")
						if !text.isEmpty { read(text) }
					}
					.padding(14)
					.background(Color.fill, in: .rect(cornerRadius: 20))
					.accessibilityLabel(Text("Link", bundle: .module))
					.accessibilityIdentifier("link")
					Button {
						read(text)
					} label: {
						Text("Continue", bundle: .module)
					}
					.buttonStyle(PageButton(.primary))
					.disabled(text.isEmpty)
					let row =
						typeSize.isAccessibilitySize
						? AnyLayout(VStackLayout(alignment: .leading, spacing: 12))
						: AnyLayout(HStackLayout(spacing: 12))
					row { otherWays }
					help.padding(.top, 16)
				}
				.padding(20)
				.frame(maxWidth: 520)
				.frame(maxWidth: .infinity)
				.animation(.default, value: failure)
			}
			.scrollDismissesKeyboard(.interactively)
			.background(Color.canvas)
			.navigationTitle(Text("Add a Pi", bundle: .module))
			.navigationBarTitleDisplayMode(.inline)
			.toolbar { close }
		}

		@ViewBuilder private var otherWays: some View {
			PasteButton(payloadType: String.self) { texts in
				Task { @MainActor in
					guard let pasted = texts.first else { return }
					text = pasted.trimmingCharacters(in: .whitespacesAndNewlines)
					read(pasted)
				}
			}
			.buttonBorderShape(.capsule)
			.tint(.primaryFill)
			Button {
				path = [.scan]
			} label: {
				Label {
					Text("Scan a QR code", bundle: .module)
				} icon: {
					Image(systemName: "qrcode.viewfinder")
				}
			}
			.buttonStyle(.bordered)
			.buttonBorderShape(.capsule)
			.accessibilityIdentifier("scan")
		}

		private var help: some View {
			VStack(alignment: .leading, spacing: 14) {
				Text("Where to find a link", bundle: .module).font(.heading(20, relativeTo: .title3))
					.accessibilityAddTraits(.isHeader)
				help(
					"laptopcomputer", Text("Your own Pi", bundle: .module),
					Text(
						"On it, open Your settings, then Sign in another device. Its link and QR code work once, for 10 minutes.",
						bundle: .module))
				help(
					"person.2", Text("Someone else's Pi", bundle: .module),
					Text("Use the invite link they sent you.", bundle: .module))
			}
		}

		private func help(_ symbol: String, _ title: Text, _ text: Text) -> some View {
			HStack(alignment: .firstTextBaseline, spacing: 12) {
				Image(systemName: symbol).foregroundStyle(Color.link).frame(width: symbolWidth).accessibilityHidden(
					true)
				VStack(alignment: .leading, spacing: 2) {
					title.font(.headline)
					text.font(.subheadline).foregroundStyle(Color.quiet)
				}
			}
			.accessibilityElement(children: .combine)
		}
	}

	private struct StepPage<Content: View>: View {
		let title: String
		let message: String
		@ViewBuilder let content: Content

		var body: some View {
			ScrollView {
				VStack(alignment: .leading, spacing: 16) {
					Text(verbatim: title)
						.font(.heading(28, relativeTo: .title))
						.accessibilityAddTraits(.isHeader)
					Text(verbatim: message).foregroundStyle(Color.quiet)
					content
				}
				.padding(20)
				.frame(maxWidth: 520, alignment: .leading)
				.frame(maxWidth: .infinity)
			}
			.scrollBounceBehavior(.basedOnSize)
			.background(Color.canvas)
			.navigationBarTitleDisplayMode(.inline)
		}
	}

	private struct ReviewPage: View {
		let pis: RemotePis
		let link: PiLink
		let done: (RemotePiID, String) -> Void
		let other: (() -> Void)?
		let asksName: (_ note: String) -> Void
		let joins: (URL) -> Void
		@State private var failed: RemoteFailure?
		@State private var isWorking = false

		private var failure: RemoteFailure? { link.refusal ?? failed }

		var body: some View {
			StepPage(title: title, message: message) {
				if let host = link.host {
					Label {
						Text(verbatim: host).font(.body.monospaced()).textSelection(.enabled)
					} icon: {
						Image(systemName: link.refusal == nil ? "globe" : "lock.open").foregroundStyle(Color.quiet)
					}
					.frame(maxWidth: .infinity, alignment: .leading)
					.padding(14)
					.background(Color.fill, in: .rect(cornerRadius: 20))
				}
				if let failure { Note(failure).transition(.opacity) }
				if case .radiusPi = link, pis.accountState == .signedOut {
					RadiusSignInView(pis: pis)
				} else if failure.map({ $0.remedy == .retry }) ?? true {
					Button(action: follow) {
						if isWorking {
							ProgressView().tint(.white)
						} else {
							Text(verbatim: action)
						}
					}
					.buttonStyle(PageButton(.primary))
					.disabled(isWorking)
					.accessibilityIdentifier("follow")
				} else if let other {
					Button(action: other) { Text("Use another link", bundle: .module) }
						.buttonStyle(PageButton(.secondary))
				}
			}
			.animation(.default, value: failure)
			.onChange(of: pis.accountState) { if case .radiusPi = link { follow() } }
		}

		private var title: String {
			switch link {
			case .signIn(.device, _, _, _), .signIn(.owner, _, _, _):
				String(localized: "Sign in to this Pi?", bundle: .module)
			case .signIn(.invite, _, _, _), .radiusInvite: String(localized: "Join this Pi?", bundle: .module)
			case .radiusPi, .page: String(localized: "Open this Pi?", bundle: .module)
			}
		}

		private var message: String {
			switch link {
			case .signIn(.device, _, _, _):
				String(
					localized:
						"The link signs this device in as whoever made it. It works once. Use it only if that was you.",
					bundle: .module)
			case .signIn(.owner, _, _, _):
				String(localized: "The link signs this device in as the Pi's owner. It works once.", bundle: .module)
			case .signIn(.invite, _, _, _):
				String(
					localized: "Someone invited you to it. Whoever runs the Pi sees what you do there.", bundle: .module
				)
			case .radiusInvite:
				String(localized: "Someone invited you to a Pi they share through Radius.", bundle: .module)
			case .radiusPi: String(localized: "It's a Pi of a Radius account.", bundle: .module)
			case .page: String(localized: "The link leads to a page of a Pi.", bundle: .module)
			}
		}

		private var action: String {
			if failure != nil { return String(localized: "Try again", bundle: .module) }
			return switch link {
			case .signIn(.device, _, _, _), .signIn(.owner, _, _, _): String(localized: "Sign in", bundle: .module)
			case .signIn(.invite, _, _, _), .radiusInvite: String(localized: "Continue", bundle: .module)
			case .radiusPi, .page: String(localized: "Open", bundle: .module)
			}
		}

		private func follow() {
			guard !isWorking else { return }
			isWorking = true
			failed = nil
			Task {
				defer { isWorking = false }
				do {
					switch try await pis.follow(link) {
					case .added(let pi, let route, _): done(pi, route)
					case .asksName(let note): asksName(note)
					case .joins(let url): joins(url)
					}
				} catch {
					failed = RemoteFailure.of(error, host: link.host ?? "Radius")
				}
			}
		}
	}

	private struct NamePage: View {
		let pis: RemotePis
		let link: PiLink
		@State var name: String
		let done: (RemotePiID, String) -> Void
		@State private var failure: RemoteFailure?
		@State private var isWorking = false
		@FocusState private var isTyping: Bool

		var body: some View {
			StepPage(
				title: String(localized: "What's your name?", bundle: .module),
				message: String(localized: "The others on this Pi see it.", bundle: .module)
			) {
				if let failure { Note(failure).transition(.opacity) }
				TextField(text: $name) { Text("Your name", bundle: .module) }
					.textContentType(.name)
					.focused($isTyping)
					.submitLabel(.join)
					.onSubmit(join)
					.padding(14)
					.background(Color.fill, in: .rect(cornerRadius: 20))
					.accessibilityIdentifier("name")
				Button(action: join) {
					if isWorking { ProgressView().tint(.white) } else { Text("Join", bundle: .module) }
				}
				.buttonStyle(PageButton(.primary))
				.disabled(isWorking || trimmed.isEmpty)
			}
			.animation(.default, value: failure)
			.onAppear { isTyping = true }
		}

		/// The Pi takes a name of at most 200 characters.
		private var trimmed: String { String(name.trimmingCharacters(in: .whitespacesAndNewlines).prefix(200)) }

		private func join() {
			guard !isWorking, !trimmed.isEmpty else { return }
			isWorking = true
			failure = nil
			Task {
				defer { isWorking = false }
				do {
					if case .added(let pi, let route, _) = try await pis.follow(link, name: trimmed) { done(pi, route) }
				} catch {
					failure = RemoteFailure.of(error, host: link.host ?? "")
				}
			}
		}
	}

	private struct JoinPage: View {
		let pis: RemotePis
		let url: URL
		let done: (RemotePiID, String) -> Void
		@Environment(\.webAuthenticationSession) private var browser
		@State private var isWorking = false
		@State private var isWaiting = false
		@State private var joinsHere = false

		var body: some View {
			StepPage(
				title: String(localized: "How do you want to join?", bundle: .module),
				message: String(
					localized:
						"With your Radius account, the Pi is in your list on every device. Without one, it stays on this device.",
					bundle: .module)
			) {
				if isWaiting {
					Note(
						title: String(localized: "Not in your list yet", bundle: .module),
						message: String(
							localized:
								"If you finished joining, it shows in your list in a moment. Otherwise try again.",
							bundle: .module))
				}
				if pis.accountState == .signedOut {
					RadiusSignInView(pis: pis)
				} else {
					Button(action: joinWithAccount) {
						if isWorking {
							ProgressView().tint(.white)
						} else {
							Text("Join as \(pis.accountState.account?.user ?? "Radius")", bundle: .module)
						}
					}
					.buttonStyle(PageButton(.primary))
					.disabled(isWorking)
				}
				Button {
					joinsHere = true
				} label: {
					Text("Join without an account", bundle: .module)
				}
				.buttonStyle(PageButton(.secondary))
				.accessibilityIdentifier("join-here")
			}
			.navigationDestination(isPresented: $joinsHere) {
				JoinWebPage(pis: pis, url: url, done: done)
			}
		}

		private func joinWithAccount() {
			isWorking = true
			isWaiting = false
			let before = Set(pis.sections.flatMap(\.pis).map(\.id))
			Task {
				// The sheet ends on the Pi's own page, and throws when the person closes it.
				_ = try? await browser.authenticate(
					using: url, callback: .customScheme(pis.configuration.scheme), additionalHeaderFields: [:])
				await pis.refresh()
				isWorking = false
				let joined = pis.sections.flatMap(\.pis).first { !before.contains($0.id) }
				if let joined { done(joined.id, "/") } else { isWaiting = true }
			}
		}
	}

	private struct JoinWebPage: View {
		let pis: RemotePis
		let url: URL
		let done: (RemotePiID, String) -> Void
		@State private var page: WebPage?
		@State private var store = UUID()
		@State private var isJoined = false
		@State private var steps: Steps?

		@MainActor @Observable
		final class Steps: WebPage.NavigationDeciding {
			private(set) var join: RadiusJoin
			private(set) var address: URL?

			init(_ join: RadiusJoin) {
				self.join = join
			}

			func decidePolicy(
				for action: WebPage.NavigationAction, preferences: inout WebPage.NavigationPreferences
			) async -> WKNavigationActionPolicy {
				guard let target = action.target, !target.isMainFrame, let url = action.request.url,
					join.unframes(url, for: Origin(action.source.securityOrigin))
				else { return .allow }
				address = url
				return .cancel
			}
		}

		var body: some View {
			Group {
				if let page {
					WebView(page)
						.overlay(alignment: .top) {
							if page.isLoading { ProgressView(value: page.estimatedProgress).progressViewStyle(.linear) }
						}
				} else {
					ProgressView()
				}
			}
			.background(Color.canvas)
			.navigationTitle(Text(verbatim: page?.url?.host() ?? url.host() ?? ""))
			.navigationBarTitleDisplayMode(.inline)
			.onAppear {
				guard page == nil, let join = RadiusJoin(invite: url) else { return }
				let steps = Steps(join)
				self.steps = steps
				var configuration = WebPage.Configuration()
				configuration.websiteDataStore = WKWebsiteDataStore(forIdentifier: store)
				let page = WebPage(configuration: configuration, navigationDecider: steps)
				self.page = page
				page.load(URLRequest(url: url))
			}
			.onChange(of: steps?.address) {
				if let address = steps?.address { page?.load(URLRequest(url: address)) }
			}
			.task(id: page?.isLoading) { await finish() }
			.onDisappear {
				let store = store
				page = nil
				if !isJoined { Task { await pis.abandon(store) } }
			}
		}

		private func finish() async {
			guard !isJoined, let page, !page.isLoading, let at = page.url.flatMap({ steps?.join.page(at: $0) })
			else { return }
			// This content world belongs to the app, so the page's scripts cannot change the result.
			let answer = try? await page.callJavaScript(
				RadiusJoin.signInCheck,
				arguments: ["origin": Origin(at.origin)?.serialized ?? "", "path": PageRoute.signedInPath],
				contentWorld: .defaultClient)
			guard answer as? Bool == true, !Task.isCancelled, !isJoined else { return }
			isJoined = true
			done(pis.joined(at.origin, store: store), at.route)
		}
	}
#endif
