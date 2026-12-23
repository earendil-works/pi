// What is typed as a host name, made the one a browser sends in `Host`: one rule for every host that takes one (the
// public address's field and tools, the command's `--public-host`).

/**
 * `typed` as a host name as a browser sends it in `Host`: through the URL parser, so lowercase, in punycode, its port
 * without leading zeros and without https's own (`https://P4.example.com:443/x`, `p4.example.com.:0443` and
 * `P4.Example.com` are `p4.example.com`; `münchen.example` is `xn--mnchen-3ya.example`); a scheme, a path and a trailing
 * dot cut off. `undefined` when it names none: a sign-in before the host (`a@b`), a port past 65535, an IPv6 address,
 * anything the parser refuses.
 */
export function hostNameOf(typed: string): string | undefined {
	const text = typed.trim();
	if (text === "") return undefined;
	let url: URL;
	try {
		url = new URL(text.includes("://") ? text : `https://${text}`);
	} catch {
		return undefined;
	}
	if (url.username !== "" || url.password !== "") return undefined;
	const host = url.host.replace(/\.(?=:|$)/, "");
	return HOST_NAME.test(host) ? host : undefined;
}

/** A host name with an optional port, as the public address's `Host` schema states it. */
const HOST_NAME = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*(:[0-9]{1,5})?$/;
