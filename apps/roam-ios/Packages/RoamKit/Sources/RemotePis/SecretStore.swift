import Foundation
import Security
import Synchronization

protocol SecretStore: Sendable {
	func read(_ name: String) -> Data?
	func write(_ secret: Data, as name: String) throws
	func remove(_ name: String)
	func removeAll()
}

/// The device's Keychain.
///
/// Its items are readable only while the device is unlocked, and never reach another device.
struct Keychain: SecretStore {
	let service: String

	func read(_ name: String) -> Data? {
		var query = item(name)
		query[kSecReturnData] = true
		var found: CFTypeRef?
		guard SecItemCopyMatching(query as CFDictionary, &found) == errSecSuccess else { return nil }
		return found as? Data
	}

	func write(_ secret: Data, as name: String) throws {
		let attributes: [CFString: Any] = [
			kSecValueData: secret, kSecAttrAccessible: kSecAttrAccessibleWhenUnlockedThisDeviceOnly,
		]
		var status = SecItemUpdate(item(name) as CFDictionary, attributes as CFDictionary)
		if status == errSecItemNotFound {
			status = SecItemAdd(item(name).merging(attributes) { $1 } as CFDictionary, nil)
		}
		guard status == errSecSuccess else { throw RemoteFailure.notKept }
	}

	func remove(_ name: String) {
		SecItemDelete(item(name) as CFDictionary)
	}

	func removeAll() {
		SecItemDelete(
			[
				kSecClass: kSecClassGenericPassword, kSecAttrService: service, kSecUseDataProtectionKeychain: true,
			] as CFDictionary)
	}

	private func item(_ name: String) -> [CFString: Any] {
		[
			kSecClass: kSecClassGenericPassword, kSecAttrService: service, kSecAttrAccount: name,
			kSecUseDataProtectionKeychain: true,
		]
	}
}

final class MemorySecrets: SecretStore {
	private let secrets = Mutex<[String: Data]>([:])

	func read(_ name: String) -> Data? { secrets.withLock { $0[name] } }
	func write(_ secret: Data, as name: String) { secrets.withLock { $0[name] = secret } }
	func remove(_ name: String) { secrets.withLock { _ = $0.removeValue(forKey: name) } }
	func removeAll() { secrets.withLock { $0.removeAll() } }
}
