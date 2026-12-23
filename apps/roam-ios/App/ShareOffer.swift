import RemotePis
import Sharing
import SwiftUI
import UIKit

struct ShareOffer: Identifiable {
	enum Trouble {
		case unanswered
		case gone
		case signedOut
		case failed(RemoteFailure)
		case unreadable(String)

		/// The same trouble without a file's name, for a person who may not be the one who shared.
		var withoutContent: Trouble {
			switch self {
			case .unanswered, .unreadable, .gone: .gone
			case .signedOut, .failed: self
			}
		}
	}

	let share: PendingShare
	let trouble: Trouble

	var id: UUID { share.id }
}

extension ShareOffer.Trouble {
	var title: String {
		switch self {
		case .unanswered: String(localized: "The Pi didn't take what you shared")
		case .gone: String(localized: "Shared with a sign-in that's gone")
		case .signedOut: String(localized: "You're signed out")
		case .failed(let failure): failure.title
		case .unreadable: String(localized: "A file can't be read")
		}
	}

	var message: String {
		switch self {
		case .unanswered:
			String(
				localized:
					"It may run an older Pi Roam. Take what you shared from here and add it to a session yourself.")
		case .gone:
			String(
				localized:
					"This device no longer has the Pi, or the sign-in there, that this was shared with. To keep it private, it isn't shown here. Discard it and share it again."
			)
		case .signedOut:
			String(localized: "Something you shared waits for a Pi of your account. Sign in again to continue.")
		case .failed(let failure): failure.message
		case .unreadable(let name):
			String(
				localized: "“\(name)” can't be read, so nothing was sent. Take the rest from here, or share it again.")
		}
	}
}

struct ShareOfferView: View {
	let offer: ShareOffer
	/// Whether the app still has the sign-in that the share was made with.
	///
	/// Without it another person may hold the device, so the sheet shows no text and no file.
	let showsContent: Bool
	let discard: () -> Void
	@State private var files: [URL]?
	@State private var isCopied = false
	@State private var isDiscarding = false
	@Environment(\.dismiss) private var dismiss

	var body: some View {
		let trouble = showsContent ? offer.trouble : offer.trouble.withoutContent
		NavigationStack {
			List {
				Section {
					VStack(alignment: .leading, spacing: 6) {
						Text(verbatim: trouble.title).font(.headline)
						Text(verbatim: trouble.message).foregroundStyle(.secondary)
					}
				}
				if showsContent, let text = offer.share.text {
					Section("Text") {
						Text(verbatim: text).lineLimit(8)
						Button(isCopied ? "Copied" : "Copy Text", systemImage: isCopied ? "checkmark" : "doc.on.doc") {
							UIPasteboard.general.string = text
							isCopied = true
						}
					}
				}
				if showsContent, !offer.share.files.isEmpty { Section("Files") { fileRows } }
				Section {
					Button("Discard", systemImage: "trash", role: .destructive) { isDiscarding = true }
						.confirmationDialog(
							"Discard what you shared?", isPresented: $isDiscarding, titleVisibility: .visible
						) {
							Button("Discard", role: .destructive, action: discard)
						}
				} footer: {
					Text("Until you discard it, it waits here for the next time you open the app.")
				}
			}
			.navigationTitle("Shared")
			.navigationBarTitleDisplayMode(.inline)
			.toolbar { ToolbarItem(placement: .cancellationAction) { Button("Later") { dismiss() } } }
			.task(id: showsContent) { if showsContent { files = await offer.share.copies() } }
		}
	}

	@ViewBuilder private var fileRows: some View {
		if let files {
			ForEach(files, id: \.self) { file in
				ShareLink(item: file) { Label(file.lastPathComponent, systemImage: "square.and.arrow.up") }
			}
			if files.count > 1 {
				ShareLink(items: files) { Label("Share or Save All", systemImage: "square.and.arrow.up.on.square") }
			}
			if files.count < offer.share.files.count {
				Label(
					"\(offer.share.files.count - files.count) of the files can't be read",
					systemImage: "exclamationmark.triangle"
				)
				.foregroundStyle(.secondary)
			}
		} else {
			ProgressView().frame(maxWidth: .infinity)
		}
	}
}
