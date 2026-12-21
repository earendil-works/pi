// The packages the hosts give a plugin (Pi Roam's entry points, React, Elanor, ...), by package name, and the one rule
// about them in a plugin's `package.json`: none may be a dependency (the host's copy is the one its code must use). The
// sources' install refuses a package breaking it; `pi-roam plugin check` reports it.

import { KINDS } from "./app.ts";

/** Pi Roam's own package: always the host's, whatever the host packages given. */
const ROAM = "@earendil-works/pi-roam";

/** The host packages by package name (`@base-ui/react/button` is `@base-ui/react`), Pi Roam itself among them. */
export const HOST_PACKAGES: ReadonlySet<string> = new Set([
	ROAM,
	...Object.values(KINDS).flatMap(({ hostPackages }) =>
		hostPackages.map((name) =>
			name
				.split("/")
				.slice(0, name.startsWith("@") ? 2 : 1)
				.join("/"),
		),
	),
]);

/** The fields of a `package.json` an install installs: a host package in one would be a second copy. */
const INSTALLED_FIELDS = ["dependencies", "optionalDependencies"] as const;

/**
 * Pi Roam or a host package of `hosts` that `fields` (a `package.json`, a trust boundary) lists as installed, with the
 * field; none when it lists none.
 */
export function hostDependencyIn(
	fields: Readonly<Record<string, unknown>>,
	hosts: ReadonlySet<string>,
): { readonly field: string; readonly name: string } | undefined {
	for (const field of INSTALLED_FIELDS) {
		const deps = fields[field];
		if (typeof deps !== "object" || deps === null) continue;
		const name = Object.keys(deps).find((each) => each === ROAM || hosts.has(each));
		if (name !== undefined) return { field, name };
	}
	return undefined;
}
