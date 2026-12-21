// Which key a model provider's requests use, as its own catalog (OpenRouter's, Radius's) is bound to it (`keySourceOf`):
// the stored credential's secret token, or for an owner's key value or a file's key the key's identity, a digest of its
// text (`keyDigest`: never the text, a file's may be a literal key) with where its requests go (the route's address and
// API). It moves only with the key or its destination, so a configuration change elsewhere (a header, an override, a
// custom model) keeps the list. Server code only.

import { createHash } from "node:crypto";
import type { KeyFrom, Route } from "./own.server.ts";

/** The digest of a key value's or a file key's text: what identifies it without holding it. */
export function keyDigest(text: string): string {
	return createHash("sha256").update(text).digest("hex");
}

/**
 * The key source of a provider whose key comes from `from` (the row's `keyFrom`, or `file` when a kept entry declares
 * one): the stored secret's `token`, or `digest` (`keyDigest` of the value's text) at `route`'s address and API; `""`:
 * none. A new key source drops the shown list and fetches again.
 */
export function keySourceOf(from: KeyFrom | "file", token: string, digest: string, route: Route): string {
	switch (from) {
		case "secret":
			return token;
		case "none":
			return "";
		case "file":
		case "config-value":
			return `${from}:${digest}@${route.baseUrl ?? ""} ${route.api ?? ""}`;
	}
}

/** Whether catalog key source `source` is a key value's or a file key's (else a stored secret's token). */
export function isKeyValueSource(source: string): boolean {
	return source.startsWith("file:") || source.startsWith("config-value:");
}
