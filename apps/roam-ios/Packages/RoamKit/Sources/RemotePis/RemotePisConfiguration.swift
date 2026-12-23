import Foundation

/// Where the package finds Radius and keeps its data.
public struct RemotePisConfiguration: Sendable {
	/// The address of Radius's API.
	public var gateway: URL
	/// The address of Radius's site, where the links through Radius start.
	public var shell: URL
	/// The app's URL scheme.
	public var scheme: String
	/// The Keychain service of the app's secrets.
	public var keychainService: String
	/// The folder of the app's files, which hold no secret.
	public var folder: URL

	/// A configuration with these values.
	public init(gateway: URL, shell: URL, scheme: String, keychainService: String, folder: URL) {
		self.gateway = gateway
		self.shell = shell
		self.scheme = scheme
		self.keychainService = keychainService
		self.folder = folder
	}

	/// The app's configuration, with the URL scheme from its Info.plist.
	public static func app(bundle: Bundle = .main) -> RemotePisConfiguration {
		guard let scheme = bundle.object(forInfoDictionaryKey: "RoamURLScheme") as? String,
			let identifier = bundle.bundleIdentifier
		else { preconditionFailure("Missing app identifier or URL scheme") }
		return RemotePisConfiguration(
			gateway: URL(string: "https://radius.pi.dev")!, shell: URL(string: "https://radius.earendil.com")!,
			scheme: scheme, keychainService: "\(identifier).radius",
			folder: .applicationSupportDirectory.appending(path: "RemotePis/radius", directoryHint: .isDirectory))
	}
}
