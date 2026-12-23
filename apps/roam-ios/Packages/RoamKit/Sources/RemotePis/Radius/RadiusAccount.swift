import Foundation

/// The Radius account the app is signed in to: one person in one organization.
public struct RadiusAccount: Hashable, Codable, Sendable {
	/// The address of its gateway.
	public let gateway: String
	/// The person's id at Radius, which the app never shows.
	public let principal: String
	/// Its organization's id.
	public let organization: String
	/// Its organization's name.
	public let organizationName: String
	/// The person's name or email address, if known.
	public let user: String?
}

struct RadiusCredential: Codable, Equatable, Sendable {
	var access: String
	var refresh: String
	var expires: Date
	/// The gateway that granted the tokens, which must never go to another one.
	var gateway: String
}
