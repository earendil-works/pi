// What the public address plugin's own facets share: what is typed into a host name, made one (the page's field, the
// agents' tools).

/** `Host`'s pattern (`contract.ts`). */
const HOST = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*(:[0-9]{1,5})?$/;

/**
 * `typed` as a host name: lowercase, without a scheme, a path or a trailing dot (`https://P4.example.com/x` is
 * `p4.example.com`); `undefined` when it names none.
 */
export function hostOf(typed: string): string | undefined {
	const text = typed.trim().toLowerCase();
	if (text === "") return undefined;
	let host: string;
	try {
		host = new URL(text.includes("://") ? text : `http://${text}`).host;
	} catch {
		return undefined;
	}
	host = host.replace(/\.(?=:|$)/, "");
	return HOST.test(host) ? host : undefined;
}
