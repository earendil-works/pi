// The sign-in's steps that run in a document of the Pi (owner, 2026-12-04: the app signs in itself, and reuses the kept
// sign-in as a p4 browser does; the effects `check`, `redeem` and `checkSignedIn` of ERNDL-1474's "The window's
// states"). p4's page reads its sign-in token from its origin's local storage (`p4.sign-in`; no cookie), which only a
// document of that origin can read and write. So the window first opens `/_p4/signed-in` (p4's own path: it answers 401
// without a sign-in, and its document is the origin's all the same), and each step runs as a script there, as p4's own
// link page does (`apps/p4/plugins/sign-in/link-page.ts`): its requests carry the web view's own user agent, which
// names the sign-in on `/me`. The sign-in's two steps first check that the document is still `origin/_p4/signed-in`,
// else fail (another navigation may have replaced it); the read of a page's sign-in checks only that its document is
// the Pi's. Each request goes to an address written out on the Pi's origin (no base of the document's moves it), gives
// up after the command channel's time (a local Pi answers at once; one that does not is asked again) and follows no
// redirect, so a token goes to the Pi's origin only.
//
// Why not open the owner link in the web view: a link is used up by the next one anyone asks for (`p4` in a terminal
// prints one). The link page's script would then show "This link is used up or expired.", which the app cannot tell
// from a page still loading. Here the app sees the refusal at once and asks for a fresh link.
import Foundation
import WebKit

/// Where p4's page reads its sign-in token: the origin's local storage under this key (p4's `SIGN_IN_STORAGE`).
let signInStorageKey = "p4.sign-in"

/// p4's page that answers 200 to a valid sign-in as `Bearer`, 401 otherwise (p4's `SIGNED_IN_PATH`).
let signedInPath = "/_p4/signed-in"

/// What `/_p4/signed-in` says of the sign-in kept in the document's storage.
enum KeptSignIn: Equatable {
	/// It accepted this one.
	case valid(String)
	/// None is kept.
	case none
	/// It refused this one (401). It stays kept until a redeem replaces it.
	case refused(String)
	/// The document was not `origin/_p4/signed-in` any more, or the Pi answered otherwise or not at all.
	case failed
}

/// What redeeming an owner link gave.
enum Redemption: Equatable {
	/// The sign-in p4 answered with, kept in the document's storage.
	case kept(String)
	/// p4 refused the link (403): used up or expired.
	case refused
	/// The document was not `origin/_p4/signed-in` any more, or p4 answered otherwise (a redirect included), not at
	/// all, or without a sign-in token.
	case failed
}

/// Checks the sign-in kept for `origin` in `page`'s document of `/_p4/signed-in`.
@MainActor
func checkKeptSignIn(on origin: URL, in page: WebPage) async -> KeptSignIn {
	await check(nil, on: origin, in: page)
}

/// Checks the sign-in `token` (another window's) for `origin` from `page`'s document of `/_p4/signed-in`, keeping
/// nothing.
@MainActor
func checkSignIn(_ token: String, on origin: URL, in page: WebPage) async -> KeptSignIn {
	await check(token, on: origin, in: page)
}

/// Asks `/_p4/signed-in` about `token`, or about the one the document keeps if none. A refused one is never removed:
/// the document's copy of the origin's storage may lag behind a newer one another window kept, and a removal would
/// delete that (Astra, review round 40); a redeem replaces it, and p4's page removes a refused one itself.
@MainActor
private func check(_ token: String?, on origin: URL, in page: WebPage) async -> KeptSignIn {
	var arguments = arguments(origin)
	// `null` for none: a kept `""` is a value like any other.
	arguments["token"] = token ?? NSNull()
	let answer = try? await page.callJavaScript(
		documentCheck + """
		const kept = token ?? localStorage.getItem(key);
		if (kept === null) return "none";
		try {
			const answer = await fetch(origin + path, {
				headers: { authorization: "Bearer " + kept }, cache: "no-store", redirect: "error",
				signal: AbortSignal.timeout(timeout),
			});
			if (answer.status === 200) return { valid: kept };
			return answer.status === 401 ? { refused: kept } : "failed";
		} catch {
			return "failed";
		}
		""", arguments: arguments)
	let found = answer as? [String: Any]
	if let valid = found?["valid"] as? String { return .valid(valid) }
	if let refused = found?["refused"] as? String { return .refused(refused) }
	return answer as? String == "none" ? .none : .failed
}

/// Redeems the owner `link` (`CommandChannel.ownerLink` gives only links of `origin` with a token) in `page`'s document
/// of `/_p4/signed-in`, as p4's link page does, and keeps the sign-in token p4 answers with. Only the token counts: the
/// window loads its own route, wherever the answer's `open` says the link's page would go.
@MainActor
func redeem(_ link: URL, on origin: URL, in page: WebPage) async -> Redemption {
	var arguments = arguments(origin)
	// The token as p4's link page reads it (`location.hash`), posted to the link's page without it.
	arguments["link"] = link.path(percentEncoded: true)
	arguments["token"] = link.fragment(percentEncoded: true) ?? ""
	let answer = try? await page.callJavaScript(
		documentCheck + """
		try {
			const answer = await fetch(origin + link, {
				method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token }),
				cache: "no-store", redirect: "error", signal: AbortSignal.timeout(timeout),
			});
			if (answer.status === 403) return "refused";
			if (answer.status !== 200) return "failed";
			const signIn = (await answer.json())?.token;
			if (typeof signIn !== "string" || signIn === "") return "failed";
			localStorage.setItem(key, signIn);
			return { kept: signIn };
		} catch {
			return "failed";
		}
		""", arguments: arguments)
	if let kept = (answer as? [String: Any])?["kept"] as? String { return .kept(kept) }
	return answer as? String == "refused" ? .refused : .failed
}

/// What keeping another window's sign-in did.
enum Keeping: Equatable {
	/// It is kept.
	case kept
	/// The document holds another one than the one read before (`over`): nothing kept.
	case other
	/// The document was not `origin/_p4/signed-in` any more.
	case failed
}

/// Keeps `token`, a sign-in another window of the Pi kept, in `page`'s document of `origin/_p4/signed-in`, whose
/// storage may not have it yet (WebKit hands a change of an origin's storage to each web content process later); only
/// over `over`, what the document held when read (none, or a refused one): another one there by then is not
/// overwritten (Astra, review round 41).
@MainActor
func keep(_ token: String, over: String?, on origin: URL, in page: WebPage) async -> Keeping {
	var arguments = arguments(origin)
	arguments["token"] = token
	arguments["over"] = over ?? NSNull()
	let answer = try? await page.callJavaScript(
		documentCheck + """
		if (localStorage.getItem(key) !== over) return "other";
		localStorage.setItem(key, token);
		return "kept";
		""", arguments: arguments)
	switch answer as? String {
	case "kept": return .kept
	case "other": return .other
	default: return .failed
	}
}

/// Whether the storage of `page`'s document of `origin` holds a sign-in; none when the script fails or the document is
/// another origin's (gone meanwhile).
@MainActor
func keepsSignIn(on origin: URL, in page: WebPage) async -> Bool? {
	let answer = try? await page.callJavaScript(
		"""
		if (location.origin !== origin) return null;
		return localStorage.getItem(key) !== null;
		""", arguments: arguments(origin))
	return answer as? Bool
}

/// The scripts' first step: the document is still `origin/_p4/signed-in`.
private let documentCheck = """
	if (location.origin !== origin || location.pathname !== path) return "failed";

	"""

/// The arguments every script gets: the Pi's origin as the browser serializes it, p4's path and key, and the time a
/// request may take, in milliseconds.
private func arguments(_ origin: URL) -> [String: Any] {
	[
		"origin": Origin(origin)?.serialized ?? "", "path": signedInPath, "key": signInStorageKey,
		"timeout": Int(CommandChannel.timeout / .milliseconds(1)),
	]
}
