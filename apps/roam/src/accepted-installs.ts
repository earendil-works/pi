// Apply accepts the install (base.md "Apply and restart"): a folder plugin whose `package.json` changed asks for an
// install (Chord's install mark) until its dependencies count as installed. Pi Roam never runs npm in a person's folder
// (Chord's install omits dev dependencies, which would remove the author's), and Chord doesn't watch `node_modules`, so
// the author's own `npm install` there is invisible to both. An Apply takes it as done instead: before its build, each
// marked plugin it takes counts as installed (`Plugins.installed`), which makes it dirty, so the build bundles its
// dependencies from `node_modules` as they are. A dependency missing there fails that build, naming it.
//
// A plugin whose package lists `chord.external` packages is left marked: they load through Node's module cache, so
// the processes running keep the version they loaded, and only a restart (whose discovery counts what it finds as
// installed) runs the new one. A mark the watcher reports after this reads the marks is taken by the next Apply.

import type { Context } from "@earendil-works/chord/context";
import type { Plugin } from "@earendil-works/chord/plugins";

/** What accepting installs reads of Chord's plugins: the marks, the last discovery's plugins, and `installed`. */
export type InstallMarks = {
	readonly state: { readonly value: { readonly install: readonly string[] } };
	readonly discovery: Discovered;
	installed(name: string, context: Context): Promise<void>;
};

/** The plugins of Chord's last discovery. */
export type Discovered = { readonly plugins: readonly Plugin[] };

/** Counts as installed each plugin `taken` takes that asks for an install, but one with `chord.external` packages. */
export async function acceptInstalls(
	plugins: InstallMarks,
	taken: (name: string) => boolean,
	context: Context,
): Promise<void> {
	for (const name of plugins.state.value.install) {
		if (!taken(name) || needsRestart(plugins.discovery, name)) continue;
		// A plugin sharing an install top accepted already went with it.
		if (!plugins.state.value.install.includes(name)) continue;
		await plugins.installed(name, context);
	}
}

/**
 * Whether an install for plugin `name` runs only after a restart: a plugin sharing its install top (it too, and every
 * plugin an install there counts for) lists `chord.external` packages.
 */
export function needsRestart(discovery: Discovered, name: string): boolean {
	const top = discovery.plugins.find((plugin) => plugin.name === name)?.package?.top;
	return (
		top !== undefined &&
		discovery.plugins.some((plugin) => plugin.package?.top === top && plugin.package.external.length > 0)
	);
}
