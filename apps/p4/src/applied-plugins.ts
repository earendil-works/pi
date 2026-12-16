// Which folder each host kind runs under each Chord name (target §21, "Plugins"): the base's one record of what runs,
// told apart per kind (the server, the workers, the page), so a web-only or a worker-only plugin and a rollout that
// reached only some kinds are each recorded as they are. It records folders only; what a change still owes is the
// switches' own record.
//
// It changes only on evidence. A kind's first set is its baseline, wherever it appears: the observed `scripts(kind)`
// (the server's at the start, a first page) or a rollout's step that made the kind's first set (the workers' when the
// first worker starts in it); only successful builds count, and the server's load drops the plugins whose evaluation
// failed. After each rollout, each kind takes what `deliveryOf` says reached it; everything else keeps its old folder.

import type { Built, Plugin, PluginScript } from "@earendil-works/chord/plugins";
import type { PluginName, PluginPath } from "@earendil-works/p4/v1";
import type { Delivery } from "./delivery.ts";
import { FollowedValue } from "./followed-value.ts";

/** A folder as it runs: its Chord name, its root's and its own real path, the manifest name it served (if it had one). */
export type AppliedFolder = {
	readonly plugin: PluginPath;
	readonly root: string;
	readonly dir: string;
	readonly name: PluginName | null;
};

/**
 * Per host kind (`server`, `worker`, `web`), the folder each Chord name runs. JSON for a followed value: plain arrays,
 * never changed once given.
 */
export type AppliedIdentity = { readonly kinds: { [kind: string]: AppliedFolder[] } };

/** The manifest name a folder serves now (`null`: none read), from the selection's snapshot. */
export type NameOf = (plugin: Plugin) => PluginName | null;

/** The record of which folder each kind runs, followed by the Plugins page's rows. */
export class AppliedPlugins {
	readonly followed = new FollowedValue<AppliedIdentity>({ kinds: {} });

	/** The record now. */
	get value(): AppliedIdentity {
		return this.followed.value;
	}

	/** Whether `kind` has its baseline yet. */
	has(kind: string): boolean {
		return Object.hasOwn(this.followed.value.kinds, kind);
	}

	/** Takes `scripts` (a set of `kind`) as its baseline, unless `kind` has one: its successful builds run. */
	baseline(kind: string, scripts: readonly PluginScript[], nameOf: NameOf): void {
		if (this.has(kind)) return;
		const folders = scripts.flatMap(({ plugin, built }) =>
			built.kind === "script" ? [folderOf(plugin, nameOf)] : [],
		);
		this.#set(kind, sorted(folders));
	}

	/** Drops from `kind` the plugins whose evaluation failed (`failed`, Chord names) at its load: they don't run. */
	failedToLoad(kind: string, failed: readonly string[]): void {
		const folders = this.followed.value.kinds[kind];
		if (folders === undefined || failed.length === 0) return;
		const gone = new Set(failed);
		this.#set(
			kind,
			folders.filter(({ plugin }) => !gone.has(plugin)),
		);
	}

	/** Takes what `delivery` says reached each kind of `kinds` of what `built` shipped; the rest keeps its folder. */
	delivered(delivery: Delivery, built: Built, kinds: readonly string[], nameOf: NameOf): void {
		for (const kind of kinds) {
			const folders = this.followed.value.kinds[kind];
			// A kind with no baseline yet takes its first set as its baseline, not from a delivery.
			if (folders === undefined) continue;
			const byPlugin = new Map(folders.map((folder) => [folder.plugin as string, folder]));
			let changed = false;
			for (const plugin of delivery.removed.get(kind) ?? []) changed = byPlugin.delete(plugin) || changed;
			for (const [name, plugin] of Object.entries(built.plugins)) {
				// Chord names the plugins it built: a plugin's Chord name enters p4 here.
				if (!delivery.delivered(name as PluginPath, kind)) continue;
				byPlugin.set(name, folderOf(plugin, nameOf));
				changed = true;
			}
			if (changed) this.#set(kind, sorted([...byPlugin.values()]));
		}
	}

	/** Sets `kind`'s folders, publishing the record when they differ from the ones before, field by field. */
	#set(kind: string, folders: AppliedFolder[]): void {
		const before = this.followed.value.kinds[kind];
		if (before !== undefined && sameFolders(before, folders)) return;
		this.followed.set({ kinds: { ...this.followed.value.kinds, [kind]: folders } });
	}
}

/** `plugin` as it runs, with the name it serves. */
function folderOf(plugin: Plugin, nameOf: NameOf): AppliedFolder {
	// The discovery names the plugins it found: a plugin's Chord name enters p4 here.
	return { plugin: plugin.name as PluginPath, root: plugin.root, dir: plugin.dir, name: nameOf(plugin) };
}

/** `folders` by Chord name. */
function sorted(folders: AppliedFolder[]): AppliedFolder[] {
	return folders.sort((a, b) => (a.plugin < b.plugin ? -1 : a.plugin > b.plugin ? 1 : 0));
}

/** Whether two sorted lists hold the same folders, field by field. */
function sameFolders(a: readonly AppliedFolder[], b: readonly AppliedFolder[]): boolean {
	return (
		a.length === b.length &&
		a.every(
			(folder, at) =>
				folder.plugin === b[at]!.plugin &&
				folder.root === b[at]!.root &&
				folder.dir === b[at]!.dir &&
				folder.name === b[at]!.name,
		)
	);
}
