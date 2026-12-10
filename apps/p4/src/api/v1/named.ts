// Named page-wide values (`/v1/web`): a React context or a value one plugin provides and others read, by its name.
// A plugin's contract is bundled as a copy into every facet that imports it, so a context it created would be one per
// copy: a provider in one plugin's copy and a reader in another's would never meet. A named one is created once on the
// page (here, the base's one instance) and every copy asking for its name gets the same.

import { type Context, createContext } from "react";

/** Every named context made on this page, by name: one per name declared, for the page's life. */
const contexts = new Map<string, Context<unknown>>();

/** Every named value made on this page, by name (see `namedValue`). */
const values = new Map<string, unknown>();

/**
 * The page's React context named `name` (a plugin's name: `<plugin>.<short>`, `transcriptPlugin.id("session-side")`):
 * made at the first ask with `fallback` as what a reader outside every provider gets, the same object for every later
 * ask, whichever copy of a contract asks. Its type is the declarer's promise: every copy declares it the same.
 */
export function namedContext<T>(name: string, fallback: T): Context<T> {
	let found = contexts.get(name);
	if (found === undefined) {
		found = createContext<unknown>(fallback);
		found.displayName = name;
		contexts.set(name, found);
	}
	// One declaration per name, of one type, in a plugin's contract: what every copy of it asks for.
	return found as Context<T>;
}

/**
 * The page's value named `name`, made by `make` at the first ask and the same for every later ask, whichever copy of
 * a contract asks: page-wide state a contract keeps beside its exports (a map of what was shown where). It lives for
 * the page's life; what it holds is the declarer's to bound.
 */
export function namedValue<T>(name: string, make: () => T): T {
	if (!values.has(name)) values.set(name, make());
	// One declaration per name, of one type: what every copy of the contract asks for.
	return values.get(name) as T;
}
