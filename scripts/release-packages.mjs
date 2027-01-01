import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

/** The apps published at the packages' lockstep version, by package name; the other apps are never published. */
export const LOCKSTEP_APPS = new Set(["@earendil-works/pi-roam"]);

/**
 * The packages that are published: the non-private direct subfolders of `root`, the `packages/*` workspaces.
 * Nested folders are never searched, so leftover build output such as `packages/coding-agent/binaries/<platform>`
 * (which holds copies of the coding-agent's package.json) is not mistaken for a package.
 */
export function getPublicWorkspacePackages(root = "packages") {
	return readdirSync(root, { withFileTypes: true })
		.filter((entry) => entry.isDirectory() && existsSync(join(root, entry.name, "package.json")))
		.map((entry) => join(root, entry.name))
		.sort()
		.map((directory) => ({
			directory,
			...JSON.parse(readFileSync(join(directory, "package.json"), "utf8")),
		}))
		.filter((pkg) => pkg.private !== true)
		.map(({ directory, name, version }) => ({ directory, name, version }));
}

/**
 * The changelogs a release dates and CI holds to the newest tag: the published packages' and those of the lockstep apps
 * (Pi Roam's, `apps/roam/CHANGELOG.md`) in `apps` beside `root`. A package without one is left out.
 */
export function getReleasedChangelogs(root = "packages") {
	const appRoot = join(dirname(root), "apps");
	const apps = existsSync(appRoot)
		? getPublicWorkspacePackages(appRoot).filter(({ name }) => LOCKSTEP_APPS.has(name))
		: [];
	return [...getPublicWorkspacePackages(root), ...apps]
		.map(({ directory }) => join(directory, "CHANGELOG.md"))
		.filter((path) => existsSync(path));
}
