// Which pages may use the owner's access to one of this device's forwards, judged by the request's `Origin`, as pi-env
// judges a Radius machine's (its `origin.rs`). Radius serves every forward below one domain (`fwd--<label>--<id>.` and
// `pub--<label>--<id>.<domain>`), which is no public suffix, so all of them are one site: the owner's `SameSite=Lax`
// view cookie of a forward goes with a request any forward's page makes, also a stranger's public forward the owner
// opens, and a dev server behind the forward seldom checks `Origin`. So the owner's channels are refused when their
// `Origin` is a page the owner's access must not serve:
// - a WebSocket from anything but the forward's own origin and this Pi's other `fwd--` forwards (a front end on one
//   port talking to a back end on another): browsers send `Origin` with every WebSocket handshake;
// - a request other than GET and HEAD from another page of Radius's domain (another Pi's forward, any public one).
//   Other sites may still post (OAuth `form_post` callbacks, payment redirects): their cross-site requests carry no Lax
//   cookie anyway. GET and HEAD, which a navigation makes, pass.
// Anonymous channels carry no credentials: their `Origin` grants nothing and is not judged.

/** Where a request's `Origin` is, seen from the forward at its public origin. */
type Source = "forward" | "sibling" | "radius" | "elsewhere";

/**
 * Whether the owner's channel of `kind` with `method` and the `Origin` values `origins` may reach the forward at
 * `publicOrigin` (see the file's head).
 */
export function ownerAdmitted(
	kind: "http" | "ws",
	method: string,
	origins: readonly string[],
	publicOrigin: string,
): boolean {
	return origins.every((origin) => {
		const source = sourceOf(origin, publicOrigin);
		if (source === "forward" || source === "sibling") return true;
		if (kind === "ws") return false;
		return source === "elsewhere" || method === "GET" || method === "HEAD";
	});
}

/** Where `origin` is, seen from the forward at `publicOrigin` (`<scheme>://<fwd|pub>--<label>--<id>.<domain>`). */
function sourceOf(origin: string, publicOrigin: string): Source {
	if (origin === publicOrigin) return "forward";
	const [scheme, host] = splitOnce(publicOrigin, "://");
	const [first, domain] = splitOnce(host, ".");
	// `null`: a sandboxed page, a local file, a redirect across origins.
	const [otherScheme, otherHost] = splitOnce(origin, "://");
	if (domain === "" || otherHost === "") return "elsewhere";
	const label = first.split("--")[1];
	const [otherFirst, otherDomain] = splitOnce(otherHost, ".");
	const sibling = /^fwd--([a-z0-9]+)--([a-z0-9]+)$/.exec(otherFirst);
	if (otherScheme === scheme && otherDomain === domain && sibling !== null && sibling[1] === label) return "sibling";
	return otherHost === domain || otherHost.endsWith(`.${domain}`) ? "radius" : "elsewhere";
}

/** `text` split at the first `separator`: the two parts, or `text` and `""` when it has none. */
function splitOnce(text: string, separator: string): [string, string] {
	const at = text.indexOf(separator);
	return at < 0 ? [text, ""] : [text.slice(0, at), text.slice(at + separator.length)];
}
