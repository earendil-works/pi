#if os(iOS)
	import AuthenticationServices
	import SwiftUI
	import UIKit

	struct RadiusSignInView: View {
		let pis: RemotePis
		var title: LocalizedStringResource = LocalizedStringResource("Sign in with Radius", bundle: #bundle)
		var kind = PageButton.Kind.primary
		@Environment(\.webAuthenticationSession) private var browser
		@State private var showsCode = false

		var body: some View {
			VStack(spacing: 12) {
				switch pis.signInStep {
				case .failed(let failure): Note(failure).transition(.opacity)
				case .closed:
					Text("Sign-in didn’t finish. Tap the button to try again.", bundle: .module)
						.font(.subheadline)
						.foregroundStyle(Color.quiet)
						.frame(maxWidth: .infinity, alignment: .leading)
				case .idle, .browser, .code, .finishing: EmptyView()
				}
				Button {
					Task {
						await pis.signIn { page in
							_ = try await browser.authenticate(
								using: page, callback: .customScheme(pis.configuration.scheme),
								additionalHeaderFields: [:])
						}
					}
				} label: {
					switch pis.signInStep {
					case .browser, .finishing:
						HStack(spacing: 10) {
							ProgressView().tint(kind == .primary ? .white : .link)
							Text("Signing in…", bundle: .module)
						}
					case .idle, .closed, .failed, .code: Text(title)
					}
				}
				.buttonStyle(PageButton(kind))
				.disabled(pis.signInStep.isRunning)
				.accessibilityIdentifier("radius-sign-in")
				Button {
					showsCode = true
				} label: {
					Text("Use a code instead", bundle: .module).font(.subheadline).padding(.vertical, 6)
				}
				.disabled(pis.signInStep.isRunning)
				.accessibilityIdentifier("radius-code")
			}
			.animation(.default, value: pis.signInStep)
			.sheet(isPresented: $showsCode) { RadiusCodeView(pis: pis) }
		}
	}

	struct RadiusCodeView: View {
		let pis: RemotePis
		@Environment(\.dismiss) private var dismiss
		@Environment(\.webAuthenticationSession) private var browser
		@State private var sheet: Task<Void, Never>?

		var body: some View {
			NavigationStack {
				ScrollView {
					VStack(spacing: 20) {
						switch pis.signInStep {
						case .code(let code, let page, let filled, let expires):
							approve(code, at: page, filled: filled, before: expires)
						case .failed(let failure):
							Note(failure)
							Button {
								Task { await pis.signInWithCode() }
							} label: {
								Text("Get a new code", bundle: .module)
							}
							.buttonStyle(PageButton(.primary))
						case .idle, .closed, .browser, .finishing:
							ProgressView().controlSize(.large).padding(.vertical, 60)
						}
					}
					.padding(24)
					.frame(maxWidth: 480)
					.frame(maxWidth: .infinity)
				}
				.background(Color.canvas)
				.navigationTitle(Text("Sign in with a code", bundle: .module))
				.navigationBarTitleDisplayMode(.inline)
				.toolbar {
					ToolbarItem(placement: .cancellationAction) {
						Button(role: .cancel) { dismiss() }
					}
				}
			}
			.tint(.link)
			.presentationDetents([.medium, .large])
			.task {
				await pis.signInWithCode()
				if pis.signInStep == .idle { dismiss() }
			}
			.onChange(of: pis.signInStep) { if pis.signInStep == .finishing { sheet?.cancel() } }
			.onDisappear {
				sheet?.cancel()
				pis.cancelSignIn()
			}
		}

		@ViewBuilder private func approve(
			_ code: String, at page: URL, filled: URL, before expires: Date
		) -> some View {
			Text("Approve this code at Radius, here or on another device.", bundle: .module)
				.foregroundStyle(Color.quiet)
				.multilineTextAlignment(.center)
			Text(verbatim: code)
				.font(.system(.largeTitle, design: .monospaced, weight: .semibold))
				.minimumScaleFactor(0.5)
				.lineLimit(1)
				.textSelection(.enabled)
				.accessibilityLabel(Text(verbatim: code.map(String.init).joined(separator: " ")))
				.accessibilityIdentifier("radius-user-code")
			Button {
				UIPasteboard.general.string = code
				sheet = Task {
					_ = try? await browser.authenticate(
						using: filled, callback: .customScheme(pis.configuration.scheme), additionalHeaderFields: [:])
				}
			} label: {
				Text("Copy code and approve", bundle: .module)
			}
			.buttonStyle(PageButton(.primary))
			.accessibilityIdentifier("radius-approve")
			VStack(spacing: 4) {
				Text("On another device, open \(page.host() ?? "")\(page.path()).", bundle: .module).textSelection(
					.enabled)
				Text("The code counts for \(Text(expires, style: .timer)).", bundle: .module).monospacedDigit()
			}
			.font(.footnote)
			.foregroundStyle(Color.quiet)
			.multilineTextAlignment(.center)
		}
	}
#endif
