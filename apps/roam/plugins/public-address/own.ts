// What the public address plugin's own facets share: what is typed into a host name, made one (the page's field, the
// agents' tools).

/** `Host`'s pattern (`contract.ts`). */
const HOST = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*(:[0-9]{1,5})?$/;

/**
 * `typed` as a host name: lowercase, without a scheme, a path, a trailing dot or https's own port, as a browser sends it
 * in `Host` (`https://P4.example.com:443/x` and `p4.example.com:443` are `p4.example.com`: Pi's addresses there are
 * https); `undefined` when it names none (a port past 65535 too).
 */
export function hostOf(typed: string): string | undefined {
	const text = typed.trim().toLowerCase();
	if (text === "") return undefined;
	let host: string;
	try {
		host = new URL(text.includes("://") ? text : `https://${text}`).host;
	} catch {
		return undefined;
	}
	host = host.replace(/\.(?=:|$)/, "");
	return HOST.test(host) ? host : undefined;
}
