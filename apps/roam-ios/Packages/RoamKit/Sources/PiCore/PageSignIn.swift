// The sign-in's steps that run in a document of the Pi (owner, 2026-12-04: the app signs in itself, and reuses the kept
// sign-in as a browser does; the effects `check` and `redeem` of ERNDL-1474's "The window's states"). Pi Roam's page
// reads its sign-in token from its origin's local storage (`pi.sign-in`; no cookie), which only a document of that
// origin can read and write. So the window first opens `/_pi-roam/signed-in` (Pi Roam's own path: it answers 401
// without a sign-in, and its document is the origin's all the same), and each step runs as a script there, as Pi Roam's
// own link page does (`apps/roam/plugins/sign-in/link-page.ts`): its requests carry the web view's own user agent,
// which names the sign-in on `/me`. The sign-in's two steps first check that the document is still
// `origin/_pi-roam/signed-in`, else fail (another navigation may have replaced it). Each request goes to an address
// written out on the Pi's origin (no base of the document's moves it), gives up after the command channel's time (a
// local Pi answers at once; one that does not is asked again) and follows no redirect, so a token goes to the Pi's
// origin only.
//
// Why not open the owner link in the web view: a link is used up by the next one anyone asks for (`pi-roam` in a
// terminal prints one). The link page's script would then show "This link is used up or expired.", which the app cannot
// tell from a page still loading. Here the app sees the refusal at once and asks for a fresh link.

import Foundation

/// What `/_pi-roam/signed-in` says of the sign-in kept in the document's storage.
enum KeptSignIn: Equatable {
	/// It accepted this one.
	case valid(String)
	/// None is kept.
	case none
	/// It refused this one (401).
	///
	/// It stays kept until a redeem replaces it.
	case refused(String)
	/// The document was not `origin/_pi-roam/signed-in` any more, or the Pi answered otherwise or not at all.
	case failed
}

/// What redeeming an owner link gave.
enum Redemption: Equatable {
	/// The sign-in Pi Roam answered with, kept in the document's storage.
	case kept(String)
	/// Pi Roam refused the link (403): used up or expired.
	case refused
	/// The document was not `origin/_pi-roam/signed-in` any more, or Pi Roam answered otherwise (a redirect included),
	/// not at all, or without a sign-in token.
	case failed
}

/// What keeping another window's sign-in did.
enum Keeping: Equatable {
	/// It is kept.
	case kept
	/// The document holds another one than the one read before (`over`): nothing kept.
	case other
	/// The document was not `origin/_pi-roam/signed-in` any more.
	case failed
}

/// The sign-in's steps, each a script run in the document of `/_pi-roam/signed-in` a page shows.
public enum PageSignIn {
	/// Runs a script in the page's document: WebKit's page (PageHost.swift), or a stand-in.
	public protocol Evaluator {
		/// Runs `script` as the body of an async function with `arguments` as its parameters, in the page's main frame
		/// and world: what it returned.
		///
		/// - Throws: The script threw, or its document went away under it.
		func evaluate(_ script: String, arguments: sending [String: Any]) async throws -> Any?
	}

	/// Where Pi Roam's page reads its sign-in token: the origin's local storage under this key (Pi Roam's
	/// `SIGN_IN_STORAGE`).
	static let storageKey = "pi.sign-in"

	/// Checks the sign-in kept for `origin` in the document of `/_pi-roam/signed-in` that `page` shows.
	static func checkKept(on origin: URL, in page: some Evaluator) async -> KeptSignIn {
		await ask(about: nil, on: origin, in: page)
	}

	/// Checks the sign-in `token` (another window's) for `origin` from the document of `/_pi-roam/signed-in` that
	/// `page` shows, keeping nothing.
	static func check(_ token: String, on origin: URL, in page: some Evaluator) async -> KeptSignIn {
		await ask(about: token, on: origin, in: page)
	}

	/// Asks `/_pi-roam/signed-in` about `token`, or about the one the document keeps if none.
	///
	/// A refused one is never removed: the document's copy of the origin's storage may lag behind a newer one another
	/// window kept, and a removal would delete that; a redeem replaces it, and Pi Roam's page removes a refused one
	/// itself.
	private static func ask(about token: String?, on origin: URL, in page: some Evaluator) async -> KeptSignIn {
		var arguments = arguments(origin)
		// `null` for none: a kept `""` is a value like any other.
		arguments["token"] = token ?? NSNull()
		let answer = try? await page.evaluate(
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

	/// Redeems the owner `link` (one of `origin` with a token) in the document
	/// of `/_pi-roam/signed-in` that `page` shows, as Pi Roam's link page does, and keeps the sign-in token Pi Roam
	/// answers with.
	///
	/// Only the token counts: the window loads its own route, wherever the answer's `open` says the link's page would
	/// go.
	static func redeem(_ link: URL, on origin: URL, in page: some Evaluator) async -> Redemption {
		var arguments = arguments(origin)
		// The token as Pi Roam's link page reads it (`location.hash`), posted to the link's page without it.
		arguments["link"] = link.path(percentEncoded: true)
		arguments["token"] = link.fragment(percentEncoded: true) ?? ""
		let answer = try? await page.evaluate(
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

	/// Keeps `token`, a sign-in another window of the Pi kept, in the document of `origin/_pi-roam/signed-in` that
	/// `page` shows, only over `over`, what the document held when read (none, or a refused one).
	///
	/// The document's storage may not have it yet: WebKit hands a change of an origin's storage to each web content
	/// process later. Another one there by then is not overwritten.
	static func keep(_ token: String, over: String?, on origin: URL, in page: some Evaluator) async -> Keeping {
		var arguments = arguments(origin)
		arguments["token"] = token
		arguments["over"] = over ?? NSNull()
		let answer = try? await page.evaluate(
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

	/// How long one request of the sign-in may take.
	static let timeout = Duration.seconds(5)

	/// The scripts' first step: the document is still `origin/_pi-roam/signed-in`.
	private static let documentCheck = """
		if (location.origin !== origin || location.pathname !== path) return "failed";

		"""

	/// The arguments every script gets: the Pi's origin as the browser serializes it, Pi Roam's path and key, and the
	/// time a request may take, in milliseconds.
	private static func arguments(_ origin: URL) -> [String: Any] {
		[
			"origin": Origin(origin)?.serialized ?? "", "path": PageRoute.signedInPath, "key": storageKey,
			"timeout": Int(timeout / .milliseconds(1)),
		]
	}
}
