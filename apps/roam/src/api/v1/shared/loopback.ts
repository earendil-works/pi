// Whether an address is this machine's own: one rule for every host (an MCP server's key, the invite sheet's note on
// a link that works only here).

/** Whether `url`'s host is this machine's own: `localhost`, `127.0.0.0/8` or `::1` (`URL.hostname`'s `[::1]`). */
export function isLoopback(url: URL): boolean {
	return LOOPBACK_HOST.test(url.hostname);
}

/** A loopback host as `URL.hostname` writes it. */
const LOOPBACK_HOST = /^(localhost|127(\.\d{1,3}){3}|\[::1\])$/;
