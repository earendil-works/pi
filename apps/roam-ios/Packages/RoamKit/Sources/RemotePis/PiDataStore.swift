import CryptoKit
import Foundation

/// The identifier of the data store that `account` has for a Pi.
///
/// Two accounts never share a store, because erasing one at sign-out may be interrupted. The person's id goes in only
/// as a hash, because windows store the identifier.
func piDataStoreID(account: RadiusAccount, organization: String, server: String) -> UUID {
	let parts = [account.gateway, account.organization, account.principal, organization, server]
	let key = parts.map { "\($0.utf8.count):\($0)" }.joined()
	let digest = Array(SHA256.hash(data: Data(key.utf8)))
	return UUID(
		uuid: (
			digest[0], digest[1], digest[2], digest[3], digest[4], digest[5], digest[6], digest[7],
			digest[8], digest[9], digest[10], digest[11], digest[12], digest[13], digest[14], digest[15]
		))
}
