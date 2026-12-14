// Whether the browser comes back from a provider's sign-in page to where the flow waits for it, one rule for the redirect
// catcher (`redirect-catcher.ts`) and the sign-in form (`sign-in-form.tsx`): a loopback address (`localhost`,
// `127.0.0.1`) is reached only by a browser on the machine Pi runs on, which shows Pi's page on a loopback origin itself;
// any other address is reached from its own origin. A browser that can't come back (a phone on Pi's public address,
// sent to its own `localhost`) ends on a page that can't load, whose address the person pastes instead. A pasted
// `code#state` or bare code becomes that address, as the browser would have had it.

/** Whether `url` is on this machine's loopback, over `http:`. */
export function isLoopback(url: URL): boolean {
	return url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname);
}

/** The loopback host names a provider's loopback-only flow sends the browser back to. */
const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(["localhost", "127.0.0.1"]);

/**
 * Whether a browser showing a page on `page` (an origin) reaches return address `address`: the page's own origin, or a
 * loopback address from a loopback page. An address that isn't one (none, or `code#state`) is never reached.
 */
export function reachesReturn(address: string | undefined, page: string): boolean {
	const to = address === undefined ? null : URL.parse(address);
	if (to === null) return false;
	const from = new URL(page);
	return to.origin === from.origin || (isLoopback(to) && isLoopback(from));
}

/**
 * What the person pasted for return address `address`, as the flow reads a pasted address: an address as it is; its
 * query alone, a `code#state` or a bare code (copied from the page's address or from the provider) as `address`
 * carrying them.
 */
export function pastedReturn(pasted: string, address: string): string {
	const value = pasted.trim();
	if (URL.canParse(value)) return value;
	const url = new URL(address);
	if (value.includes("=")) {
		// The address's query alone (`code=…&state=…`).
		url.search = value.slice(value.indexOf("?") + 1);
		return url.href;
	}
	const [code = "", state] = value.split("#", 2);
	url.searchParams.set("code", code);
	if (state !== undefined) url.searchParams.set("state", state);
	return url.href;
}
