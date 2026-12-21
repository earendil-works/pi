// Judged rows for tests of what a by-name action takes (`plugin-rows.test.ts`, `recheck.test.ts`): folders judged by
// the manifest's rules from manifests made in memory, and a record of what runs.

import type { Plugin } from "@earendil-works/chord/plugins";
import type { PluginName, PluginPath } from "@earendil-works/pi-roam/v1";
import type { AppliedFolder, AppliedIdentity } from "../src/applied-plugins.ts";
import { folderLocation } from "../src/plugin-files.ts";
import { readManifest } from "../src/plugin-manifest.ts";
import { type CandidateRead, judgeFolders, type OwnerLayer, type SelectionSnapshot } from "../src/plugin-selection.ts";

/** A folder `name` in `root` (its layer `layer`) whose manifest names `claims`, requiring `requires`. */
export type Folder = {
	readonly name: string;
	readonly root: string;
	readonly claims: string | undefined;
	readonly layer?: OwnerLayer;
	readonly requires?: readonly string[];
};

/** The snapshot of `folders` judged, in order. */
export function snapshotOf(folders: readonly Folder[]): SelectionSnapshot {
	const candidates: CandidateRead[] = folders.map(({ name, root, claims, layer, requires }) => {
		const dir = `${root}/${name}`;
		const plugin: Plugin = {
			name,
			dir,
			root,
			repo: dir,
			required: false,
			layout: "directory",
			facets: { server: `${dir}/server.ts` },
			package: undefined,
		};
		return {
			plugin,
			root: { origin: "yours", required: false, layer },
			manifest:
				claims === undefined
					? { kind: "missing" }
					: readManifest(
							JSON.stringify({ name: claims, version: "1.0.0", title: name, description: "x", requires }),
							"yours",
							"9.9.9",
						),
			maker: { kind: "missing" },
			lastClaim: undefined,
			docs: { readme: false, changelog: false },
		};
	});
	const verdicts = judgeFolders(candidates);
	const rows = verdicts.map(({ candidate, manifest, warnings, verdict }) => ({
		plugin: candidate.plugin.name as PluginPath,
		root: candidate.plugin.root,
		rootRequired: false,
		dir: candidate.plugin.dir,
		facets: ["server"],
		origin: "yours" as const,
		manifest,
		warnings: [...warnings],
		docs: candidate.docs,
		verdict,
		switch: null,
	}));
	const discovery = { plugins: candidates.map(({ plugin }) => plugin), shadowed: [], problems: [] };
	return {
		discovery,
		verdicts,
		rows,
		locations: new Map(discovery.plugins.map((plugin) => [plugin, folderLocation(plugin.dir)])),
	};
}

/** A record of `folders` running on the server: each `[Chord name, root, the name it serves]`. */
export function running(...folders: readonly [string, string, string | null][]): AppliedIdentity {
	return {
		kinds: {
			server: folders.map(
				([name, root, serves]): AppliedFolder => ({
					plugin: name as PluginPath,
					root,
					dir: `${root}/${name}`,
					name: serves as PluginName | null,
				}),
			),
		},
	};
}
