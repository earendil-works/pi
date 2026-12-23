import Sharing
import SwiftUI

struct ShareSheet: View {
	@Bindable var draft: ShareDraft
	let cancel: () -> Void
	let open: () -> Void
	let done: () -> Void
	@Environment(\.colorScheme) private var scheme

	var body: some View {
		NavigationStack {
			content
				.navigationTitle("New Session")
				.navigationBarTitleDisplayMode(.inline)
				.toolbar {
					if draft.isWaiting {
						ToolbarItem(placement: .confirmationAction) { Button("Done", role: .confirm, action: done) }
					} else {
						ToolbarItem(placement: .cancellationAction) {
							Button("Cancel", role: .cancel, action: cancel).disabled(draft.isHandingOver)
						}
						ToolbarItem(placement: .confirmationAction) {
							Button("Open", role: .confirm, action: open).disabled(!draft.isReady)
						}
					}
				}
		}
		.tint(accent)
	}

	@ViewBuilder private var content: some View {
		if draft.isWaiting {
			ContentUnavailableView("Saved. Open Pi to continue.", systemImage: "checkmark.circle")
		} else {
			Form {
				if draft.pis.isEmpty {
					ContentUnavailableView(
						"No Pi Yet", systemImage: "square.dashed", description: Text("Add a Pi in the app first."))
				} else {
					Section {
						TextField("Add a message", text: $draft.note, axis: .vertical)
							.lineLimit(3...8)
						shared
					} footer: {
						Text("Waits in a new session. You send it from there.")
					}
					Section { destination }
				}
				if let problem = draft.failure ?? draft.problem {
					Section { Label(problem, systemImage: "exclamationmark.triangle").foregroundStyle(.secondary) }
				}
			}
			.disabled(draft.isHandingOver)
		}
	}

	/// Pi's design token `--semantic-color-text-link`.
	private var accent: Color {
		scheme == .dark
			? Color(red: 0x78 / 255, green: 0xB5 / 255, blue: 0xD4 / 255)
			: Color(red: 0x2A / 255, green: 0x65 / 255, blue: 0x81 / 255)
	}

	@ViewBuilder private var shared: some View {
		if draft.isLoading { ProgressView().frame(maxWidth: .infinity) }
		if let text = draft.text {
			Label {
				Text(text).lineLimit(4).font(.subheadline)
			} icon: {
				Image(systemName: text.hasPrefix("http") || text.contains("\nhttp") ? "link" : "text.quote")
			}
		}
		ForEach(draft.files) { item in
			HStack(spacing: 12) {
				if let preview = item.preview {
					Image(uiImage: preview).resizable().scaledToFill()
						.frame(width: 44, height: 44).clipShape(.rect(cornerRadius: 8))
						.accessibilityHidden(true)
				} else {
					Image(systemName: "doc").font(.title2).foregroundStyle(.secondary).frame(width: 44, height: 44)
				}
				VStack(alignment: .leading) {
					Text(item.file.name).lineLimit(1).truncationMode(.middle)
					Text(Int64(item.data.count), format: .byteCount(style: .file))
						.font(.footnote).foregroundStyle(.secondary)
				}
			}
		}
	}

	@ViewBuilder private var destination: some View {
		if draft.pis.count > 1 {
			Picker("Pi", selection: $draft.pi) {
				ForEach(draft.pis) { pi in Text(pi.name).tag(Optional(pi)) }
			}
		} else {
			LabeledContent("Pi", value: draft.pi?.name ?? "")
		}
	}
}
