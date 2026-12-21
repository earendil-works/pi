// The sign-in plugin's share of the base's routes under both prefixes: each of its routes under `/_pi-roam/` is
// served under the old prefix `/_p4/` too until step 3 of the rename (`docs/install.md`, "Open"): the owner link points
// there until step 2 (the desktop apps released before the rename take no other), a relay's shell opens its sign-in
// there until step 2, and the desktop apps of step 1 and invite links made and pages loaded before the upgrade ask
// there. A page asked under the old prefix names its addresses
// there (`asRequested`). The base serves its own routes so too (`src/base-routes.ts`): `/v1` names neither prefix, so
// each keeps them.

import type { HttpRoute, HttpRouteOptions } from "@earendil-works/pi-roam/v1/server";

/** Routes as a plugin contributes them to `Http`: by `"<METHOD> <path>"`. */
type Routes = Readonly<Record<string, HttpRoute | HttpRouteOptions>>;

/** Where the base's own routes live, the sign-in plugin's among them. */
const PREFIX = "/_pi-roam/";

/** Their old prefix, served too until step 3 of the rename. */
const OLD_PREFIX = "/_p4/";

/** `routes` (keyed `"<METHOD> <path>"`) and, for each one under `/_pi-roam/`, the same route under the old prefix. */
export function baseRoutes(routes: Routes): Routes {
	const served: Record<string, HttpRoute | HttpRouteOptions> = { ...routes };
	for (const [key, route] of Object.entries(routes)) {
		const space = key.indexOf(" ");
		const path = key.slice(space + 1);
		if (path.startsWith(PREFIX)) served[`${key.slice(0, space)} ${underOldPrefix(path)}`] = route;
	}
	return served;
}

/** `address`, a base address (under `/_pi-roam/`), under the old prefix. */
export function underOldPrefix(address: string): string {
	return `${OLD_PREFIX}${address.slice(PREFIX.length)}`;
}

/**
 * `address`, a base address (under `/_pi-roam/`), under the prefix the request at `path` was asked at: under the old
 * prefix for a request there, else as it is.
 */
export function asRequested(address: string, path: string): string {
	return path.startsWith(OLD_PREFIX) ? underOldPrefix(address) : address;
}
