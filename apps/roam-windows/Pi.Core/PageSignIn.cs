// How the window signs the web view in to p4 (owner, 2026-12-04; the same in the macOS app): as a p4 browser, the web
// view keeps one sign-in per Pi in its origin's storage (`localStorage["pi.sign-in"]`, p4's `SIGN_IN_STORAGE`), which
// p4's page reads as it loads; no cookie. Only a document of that origin can reach that storage, so each step runs as a
// script in the Pi's `/_p4/signed-in` (p4's `SIGNED_IN_PATH`: without a sign-in a 401 with a text, a document of the
// Pi's origin all the same), which the window loads covered (WindowState: `Opening`), as p4's own link page and page
// tests do; its requests carry the web view's own user agent, which names the sign-in on `/me`. The scripts:
//
// - `Check`: reads the sign-in kept and asks `/_p4/signed-in` with it (`Bearer`); a refused one (401) is forgotten if
//   it is still the one read (another window may have kept a new one meanwhile), as p4's page forgets it.
// - `Redeem`: posts an owner link's token (its fragment, which a browser never sends; only a link on the Pi's origin)
//   to the link's own address (the owner's route, `/_p4/sign-in/owner/` or `/_pi-roam/sign-in/owner/`), as p4's link
//   page does, and keeps the sign-in it answers.
//
// Both run only in that document: anywhere else (another navigation replaced it) they fail. Their requests follow no
// redirect (a sign-in or a token goes to the Pi's origin only) and fail after 5 s. The scripts are async (fetch):
// PageHost runs them through DevTools' `Runtime.evaluate`, which awaits their promise (PageScript), and each answers a
// word the model reads here; a script that throws, or a document gone, is a failure. The window loads `/_p4/signed-in`
// for a sign-in only: a navigation back to it in the page's history (Alt+Left) is cancelled (PageNavigation), since it
// never says ready and the window would stay covered.
//
// Pi Roam serves its own routes under `/_pi-roam/` and under the old `/_p4/` too (step 1 of the rename), an older Pi
// under `/_p4/` alone: the window asks under `/_p4/`, takes an owner link or a route under either, and redeems an owner
// link where it points. It asks under `/_pi-roam/` in step 2 (`apps/roam/docs/install.md`, "Open").
using System.Text.Json;

namespace Pi.Core;

/// <summary>How the window signs the web view in to the Pi: the scripts it runs in a document of the Pi.</summary>
public static class PageSignIn
{
	/// <summary>The Pi's document the sign-in's scripts run in (p4's <c>SIGNED_IN_PATH</c>).</summary>
	public const string Path = "/_p4/signed-in";

	/// <summary>The address of <see cref="Path"/> on the Pi at <paramref name="origin"/>.</summary>
	public static string Address(Uri origin) => new Uri(origin, Path).AbsoluteUri;

	/// <summary>
	/// Whether <paramref name="uri"/> is the Pi at <paramref name="origin"/>'s <see cref="Path"/>, as written (an
	/// escaped spelling of it is another path, as for the page's own routes: PiOrigin.Route).
	/// </summary>
	public static bool Is(string uri, Uri origin) => PiOrigin.Contains(uri, origin) && PiOrigin.Path(uri) == Path;

	/// <summary>Where the page keeps its sign-in (p4's <c>SIGN_IN_STORAGE</c>), as script text.</summary>
	static readonly string Storage = Quoted("pi.sign-in");

	/// <summary>
	/// What each of the scripts' requests sets: no cache, no redirect (a sign-in or a token goes to the Pi's origin
	/// only), and the time a Pi has to answer, after which the request fails (as the macOS app's, the command channel's
	/// time).
	/// </summary>
	const string Request = "cache: \"no-store\", redirect: \"error\", signal: AbortSignal.timeout(5000)";

	/// <summary>
	/// The script that checks the sign-in kept, in the Pi at <paramref name="origin"/>'s <see cref="Path"/>: it answers
	/// <c>valid</c> (200), <c>none</c>, <c>refused</c> (401, forgotten) or <c>failed</c> (<see cref="Checked"/>).
	/// </summary>
	public static string Check(Uri origin) => $$"""
		(async () => {
			{{InTheDocument(origin)}}
			const token = localStorage.getItem({{Storage}});
			if (token === null) return "none";
			const response = await fetch({{Quoted(PiOrigin.Text(origin) + Path)}}, {
				headers: { authorization: "Bearer " + token }, {{Request}} });
			if (response.status === 401) {
				if (localStorage.getItem({{Storage}}) === token) localStorage.removeItem({{Storage}});
				return "refused";
			}
			return response.status === 200 ? "valid" : "failed";
		})().catch(() => "failed")
		""";

	/// <summary>What the <see cref="Check"/> script's <paramref name="answer"/> says.</summary>
	public static SignInCheck Checked(string answer) => answer switch
	{
		"valid" => SignInCheck.Valid,
		"none" => SignInCheck.None,
		"refused" => SignInCheck.Refused,
		_ => SignInCheck.Failed,
	};

	/// <summary>
	/// The prefixes of p4's own routes: <c>/_pi-roam/</c>, and the old <c>/_p4/</c>, which Pi Roam serves too until step
	/// 2 of the rename and an older Pi serves alone. The window asks under the old one (<see cref="Path"/>) and takes
	/// either from the Pi (an owner link, a route).
	/// </summary>
	public static readonly IReadOnlyList<string> OwnPrefixes = ["/_pi-roam/", "/_p4/"];

	/// <summary>
	/// Whether <paramref name="path"/> is where p4 redeems an owner link's token (its owner provider's route), under
	/// either of <see cref="OwnPrefixes"/>: Pi Roam names <c>/_p4/</c> until step 2 of the rename, then
	/// <c>/_pi-roam/</c>.
	/// </summary>
	public static bool IsOwnerPath(string path) => OwnPrefixes.Any(prefix => path == $"{prefix}sign-in/owner/");

	/// <summary>
	/// The token of <paramref name="ownerLink"/>, an owner link of the Pi at <paramref name="origin"/>: its fragment as
	/// written (escapes kept), as p4's link page reads it (<c>location.hash.slice(1)</c>); none for a link on another
	/// origin (its token is another Pi's, never posted to this one), of another route than the owner's
	/// (<see cref="IsOwnerPath"/>), or without one.
	/// </summary>
	public static string? Token(Uri ownerLink, Uri origin) =>
		PiOrigin.Contains(ownerLink.AbsoluteUri, origin) && IsOwnerPath(ownerLink.AbsolutePath) &&
		ownerLink.Fragment.Length > 1
			? ownerLink.Fragment[1..]
			: null;

	/// <summary>
	/// The script that redeems an owner link's <paramref name="token"/> (<see cref="Token"/>) in the Pi at
	/// <paramref name="origin"/>'s <see cref="Path"/>, posting it to the link's path <paramref name="ownerPath"/> (an
	/// owner's route, <see cref="IsOwnerPath"/>), and keeps the sign-in the Pi answers: it answers <c>kept</c>,
	/// <c>refused</c> (403) or <c>failed</c> (<see cref="Redeemed"/>). It holds the token: never logged.
	/// </summary>
	public static string Redeem(Uri origin, string ownerPath, string token) => $$"""
		(async () => {
			{{InTheDocument(origin)}}
			const response = await fetch({{Quoted(PiOrigin.Text(origin) + ownerPath)}}, {
				method: "POST", headers: { "content-type": "application/json" },
				body: JSON.stringify({ token: {{Quoted(token)}} }), {{Request}} });
			if (response.status === 403) return "refused";
			if (response.status !== 200) return "failed";
			const answer = await response.json();
			if (typeof answer?.token !== "string" || answer.token === "") return "failed";
			localStorage.setItem({{Storage}}, answer.token);
			return "kept";
		})().catch(() => "failed")
		""";

	/// <summary>What the <see cref="Redeem"/> script's <paramref name="answer"/> says.</summary>
	public static Redemption Redeemed(string answer) => answer switch
	{
		"kept" => Redemption.Kept,
		"refused" => Redemption.Refused,
		_ => Redemption.Failed,
	};

	/// <summary>
	/// The script's start: it fails anywhere but the Pi at <paramref name="origin"/>'s <see cref="Path"/>.
	/// </summary>
	static string InTheDocument(Uri origin) =>
		$"if (location.origin !== {Quoted(PiOrigin.Text(origin))} || location.pathname !== {Quoted(Path)}) " +
		"return \"failed\";";

	/// <summary>
	/// <paramref name="text"/> as a JavaScript string: JSON's escapes, every character outside ASCII among them.
	/// </summary>
	static string Quoted(string text) => $"\"{JsonEncodedText.Encode(text)}\"";
}
