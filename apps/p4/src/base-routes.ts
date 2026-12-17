// The base's own routes under both prefixes: each route under `BASE_PREFIX` (`/_pi-roam/`) is served under
// `OLD_BASE_PREFIX` (`/_p4/`) too until step 3 of the rename (`docs/install.md`, "Open"): the desktop apps ask the
// sign-in check there, and pages loaded before the upgrade, invite pages among them, ask there. The sign-in plugin
// serves its share so too (`plugins/sign-in/base-routes.ts`): `/v1` names neither prefix, so each keeps them.

import type { HttpRoute, HttpRouteOptions } from "@earendil-works/chord/http";
import { BASE_PREFIX, OLD_BASE_PREFIX } from "./app.ts";

/** Routes as a facet contributes them to `Http`: by `"<METHOD> <path>"`. */
type Routes = Readonly<Record<string, HttpRoute | HttpRouteOptions>>;

/** `routes` (keyed `"<METHOD> <path>"`) and, for each one under `BASE_PREFIX`, the same route under the old prefix. */
export function baseRoutes(routes: Routes): Routes {
	const served: Record<string, HttpRoute | HttpRouteOptions> = { ...routes };
	for (const [key, route] of Object.entries(routes)) {
		const space = key.indexOf(" ");
		const path = key.slice(space + 1);
		if (path.startsWith(BASE_PREFIX)) {
			served[`${key.slice(0, space)} ${OLD_BASE_PREFIX}${path.slice(BASE_PREFIX.length)}`] = route;
		}
	}
	return served;
}
