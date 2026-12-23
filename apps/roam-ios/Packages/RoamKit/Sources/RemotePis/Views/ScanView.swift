#if os(iOS)
	import AVFoundation
	import CoreImage
	import PhotosUI
	import SwiftUI
	import UIKit
	import Vision
	import VisionKit

	struct ScanView: View {
		private enum Camera {
			case asking
			case ready
			case refused
			case none
		}

		let found: (String) -> Void
		@State private var camera = Camera.asking
		@State private var photo: PhotosPickerItem?
		@State private var isEmpty = false
		@Environment(\.openURL) private var openURL

		var body: some View {
			ZStack(alignment: .bottom) {
				switch camera {
				case .asking: Color.black.ignoresSafeArea()
				case .ready: Scanner(found: found).ignoresSafeArea()
				case .refused, .none: withoutCamera
				}
				if camera == .ready || camera == .asking {
					VStack(spacing: 14) {
						if isEmpty { noCode }
						Text("Point the camera at the QR code under Sign in another device.", bundle: .module)
							.font(.subheadline)
							.multilineTextAlignment(.center)
						picker.buttonStyle(.bordered).buttonBorderShape(.capsule)
					}
					.padding(20)
					.frame(maxWidth: 480)
					.glassEffect(in: .rect(cornerRadius: 28))
					.padding()
				}
			}
			.navigationTitle(Text("Scan a QR code", bundle: .module))
			.navigationBarTitleDisplayMode(.inline)
			.task { camera = await Self.camera() }
			.onChange(of: photo) {
				guard let photo else { return }
				self.photo = nil
				Task {
					let image = try? await photo.loadTransferable(type: Data.self)
					if let text = image.flatMap(QRCode.text) { found(text) } else { isEmpty = true }
				}
			}
		}

		private var picker: some View {
			PhotosPicker(selection: $photo, matching: .images) {
				Label {
					Text("Choose a photo", bundle: .module)
				} icon: {
					Image(systemName: "photo")
				}
			}
			.accessibilityIdentifier("photo")
		}

		private var noCode: some View {
			Note(
				title: String(localized: "No QR code in that photo", bundle: .module),
				message: String(localized: "Choose one that shows the whole code.", bundle: .module))
		}

		private var withoutCamera: some View {
			ContentUnavailableView {
				Label {
					camera == .refused
						? Text("No access to the camera", bundle: .module) : Text("No camera here", bundle: .module)
				} icon: {
					Image(systemName: "qrcode.viewfinder")
				}
			} description: {
				Text("Choose a photo or a screenshot of the QR code instead.", bundle: .module)
				if isEmpty { noCode }
			} actions: {
				picker.buttonStyle(PageButton(.primary)).frame(maxWidth: 320)
				if camera == .refused {
					Button {
						if let settings = URL(string: UIApplication.openSettingsURLString) { openURL(settings) }
					} label: {
						Text("Allow the camera in Settings", bundle: .module)
					}
				}
			}
			.background(Color.canvas)
		}

		private static func camera() async -> Camera {
			guard DataScannerViewController.isSupported else { return .none }
			guard await AVCaptureDevice.requestAccess(for: .video) else { return .refused }
			return DataScannerViewController.isAvailable ? .ready : .none
		}
	}

	private struct Scanner: UIViewControllerRepresentable {
		let found: (String) -> Void

		func makeCoordinator() -> Coordinator { Coordinator(found: found) }

		func makeUIViewController(context: Context) -> DataScannerViewController {
			let scanner = DataScannerViewController(
				recognizedDataTypes: [.barcode(symbologies: [.qr])], isHighlightingEnabled: true)
			scanner.delegate = context.coordinator
			return scanner
		}

		func updateUIViewController(_ scanner: DataScannerViewController, context: Context) {
			if !scanner.isScanning { try? scanner.startScanning() }
		}

		static func dismantleUIViewController(_ scanner: DataScannerViewController, coordinator: Coordinator) {
			scanner.stopScanning()
		}

		@MainActor final class Coordinator: DataScannerViewControllerDelegate {
			private let found: (String) -> Void
			private var isDone = false

			init(found: @escaping (String) -> Void) {
				self.found = found
			}

			func dataScanner(
				_ scanner: DataScannerViewController, didAdd items: [RecognizedItem], allItems: [RecognizedItem]
			) {
				guard !isDone else { return }
				for case .barcode(let code) in items {
					guard let text = code.payloadStringValue else { continue }
					isDone = true
					UINotificationFeedbackGenerator().notificationOccurred(.success)
					found(text)
					return
				}
			}
		}
	}

	enum QRCode {
		static func text(in image: Data) -> String? {
			guard let picture = CIImage(data: image, options: [.applyOrientationProperty: true]) else { return nil }
			let detector = CIDetector(
				ofType: CIDetectorTypeQRCode, context: nil, options: [CIDetectorAccuracy: CIDetectorAccuracyHigh])
			let codes = detector?.features(in: picture).compactMap { ($0 as? CIQRCodeFeature)?.messageString }
			return codes?.first { !$0.isEmpty }
		}
	}
#endif
