// The mirror (decision "HTTP: a second address for some paths"): with `HttpOptions.mirror` the paths it covers answer
// under its prefix too. The prefix is taken off before admission, so nothing behind it knows two addresses for one
// resource, and put back on a redirect to a covered path, so a client that came under it stays there.

import type { Incoming } from "./incoming.ts";
import { splitUrl } from "./request.ts";

/**
 * A second address for some paths: `{ prefix: "/pwa", covers: ["", "notes"] }` makes `/pwa/` the root and
 * `/pwa/notes/a` the path `/notes/a`. Any other path under the prefix is a path of its own, as without a mirror.
 */
export type Mirror = {
	/** Where the covered paths answer too: a path without a slash at its end. */
	readonly prefix: string;
	/** The first segments of the paths it covers, compared as they were sent (not decoded); `""`: the root alone. */
	readonly covers: readonly string[];
};

/** `incoming` as the component reads it: under `mirror`, a request for the path after its prefix; else itself. */
export function withoutMirror(incoming: Incoming, mirror: Mirror | undefined): Incoming {
	if (mirror === undefined) return incoming;
	const { path, search } = splitUrl(incoming.url);
	const own = ownPath(path, mirror);
	if (own === undefined) return incoming;
	const origin = incoming.url.slice(0, incoming.url.indexOf("/", incoming.url.indexOf("//") + 2));
	return new MirroredRequest(incoming, `${origin}${own}${search === "" ? "" : `?${search}`}`);
}

/** A request that came under the mirror: its URL without the prefix, all else its own. */
export class MirroredRequest implements Incoming {
	readonly method: string;
	readonly url: string;
	readonly #incoming: Incoming;
	#request: Request | undefined;

	constructor(incoming: Incoming, url: string) {
		this.method = incoming.method;
		this.url = url;
		this.#incoming = incoming;
	}

	header(name: string): string | null {
		return this.#incoming.header(name);
	}

	forwarded(): boolean {
		return this.#incoming.forwarded();
	}

	cancelled(abort: (reason: unknown) => void): void {
		this.#incoming.cancelled(abort);
	}

	request(): Request {
		// Made once, as the Node side's: it takes the body over.
		this.#request ??= new Request(this.url, this.#incoming.request());
		return this.#request;
	}
}

/**
 * Where the redirect `to`, answered at `origin`, leads under `mirror`: a path it covers (also named with its origin)
 * under its prefix, anything else unchanged. A relative one (`next`) stays under the prefix by itself.
 */
export function underMirror(to: string, mirror: Mirror, origin: string): string {
	if (!/^(?:[/\\]|https?:)/i.test(to) || !URL.canParse(to, origin)) return to;
	const url = new URL(to, origin);
	if (url.origin !== origin || !isCovered(url.pathname, mirror)) return to;
	return `${mirror.prefix}${url.pathname}${url.search}${url.hash}`;
}

/**
 * The path `path` (as the URL parser left it: no dot segment in it) names without the mirror's prefix, taken off once;
 * `undefined` when it does not start with it, as a whole segment, or the mirror does not cover what follows. The prefix
 * alone is the root.
 */
function ownPath(path: string, mirror: Mirror): string | undefined {
	if (path !== mirror.prefix && !path.startsWith(`${mirror.prefix}/`)) return undefined;
	const own = path.slice(mirror.prefix.length) || "/";
	return isCovered(own, mirror) ? own : undefined;
}

/**
 * Whether `mirror` covers `path`. By its first segment as it was sent: another spelling of a covered one (`%6Eotes`) is
 * not covered, so no spelling of any other path is either. An empty one is the root's only (`//notes` is no root).
 */
function isCovered(path: string, { covers }: Mirror): boolean {
	const [, first = "", ...rest] = path.split("/");
	return covers.includes(first) && (first !== "" || rest.length === 0);
}
