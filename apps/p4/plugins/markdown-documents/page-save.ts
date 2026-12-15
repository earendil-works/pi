// A person's page saving a whole version: through the save route (`save.ts`), not a call over the page's link, which
// carries one message of at most 1 MiB while a version may be 2 MiB. Its address comes from `saveUrl` (one use, for the
// base, signed in as the person); the Markdown is the request's body. A refusal comes back as the store's own (its
// words for people in its details), any other failure as the plugin's "could not be saved" or "too large".

import { ChordError, type Context, type JsonValue } from "@earendil-works/p4/v1";
import type { Access } from "@earendil-works/p4/v1/web";
import type { DocumentKind } from "./contract.ts";
import { messages } from "./messages.ts";

/** The route's status for a refusal (its details carry the store's words) and for a body past the size. */
const REFUSED = 409;
const TOO_LARGE = 413;

/**
 * Saves `markdown` as the next version from `base` through `write`'s save address, in `ctx`; answers the version's
 * number. Rejects with the store's refusal (a newer version came), and with the plugin's words for any other failure.
 */
export async function savedVersion(
	write: Access<typeof DocumentKind.contract, "write">,
	{ markdown, base }: { readonly markdown: string; readonly base: number },
	ctx: Context,
): Promise<number> {
	const { url } = await write.saveUrl({ base }, ctx);
	const response = await fetch(url, {
		method: "PUT",
		body: markdown,
		headers: { "Content-Type": "text/markdown; charset=utf-8" },
		...(ctx.abortSignal === undefined ? {} : { signal: ctx.abortSignal }),
	});
	// The route's answers are the trust boundary: each read for the shape the route writes.
	const body: unknown = await response.json().catch(() => undefined);
	if (response.ok && isObject(body) && typeof body.version === "number") return body.version;
	if (response.status === REFUSED && isObject(body)) {
		// The store's details as JSON: the page's words for them check their shape (`useErrorText`).
		throw failed("markdown-documents: the save was refused", body.details as JsonValue);
	}
	const key = response.status === TOO_LARGE ? "tooLarge" : "saveFailed";
	throw failed(`markdown-documents: the save answered ${response.status}`, { message: messages.message(key) });
}

/** A failure of a save, its words for people in `details`. */
function failed(message: string, details: JsonValue): ChordError {
	return new ChordError({ code: "invalid", reason: "args", message, details });
}

/** Whether `value` is a plain object (the route's JSON). */
function isObject(value: unknown): value is Readonly<Record<string, unknown>> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
