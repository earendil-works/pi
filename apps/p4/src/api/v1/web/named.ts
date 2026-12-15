// Named page-wide React contexts (`/v1/web`): a context one plugin provides and others read, by its name.
// A plugin's contract is bundled as a copy into every facet that imports it, so a context it created would be one per
// copy: a provider in one plugin's copy and a reader in another's would never meet. A named one is created once on the
// page (here, the base's one instance) and every copy asking for its name gets the same.
//
// The context lives for the page's life with the first ask's fallback, so the fallback is data (`JsonValue` or
// `undefined`): a function there would keep the code of the plugin generation that asked first after every apply. What
// a provider gives is of the declared type, callbacks too: a provider's value leaves with the provider.

import { type Context, createContext } from "react";
import type { JsonValue } from "../index.ts";

/** Every named context made on this page, by name: one per name declared, for the page's life. */
const contexts = new Map<string, Context<unknown>>();

/**
 * The page's React context named `name` (a plugin's name: `<plugin>.<short>`, `transcriptPlugin.id("session-side")`):
 * made at the first ask with `fallback` as what a reader outside every provider gets, the same object for every later
 * ask, whichever copy of a contract asks. Its type is the declarer's promise: every copy declares it the same. The
 * fallback is a `T` that is data, JSON or `undefined` (see the file's head), whatever `T` allows besides.
 */
export function namedContext<T>(name: string, fallback: T & (JsonValue | undefined)): Context<T> {
	let found = contexts.get(name);
	if (found === undefined) {
		found = createContext<unknown>(fallback);
		found.displayName = name;
		contexts.set(name, found);
	}
	// One declaration per name, of one type, in a plugin's contract: what every copy of it asks for.
	return found as Context<T>;
}
