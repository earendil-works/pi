// The judged rows' lookups (`src/plugin-rows.ts`): by manifest name (chosen rows only), by Chord name and root, the
// plugins requiring a name, and what a by-name action takes: refused `moved` when a kind runs the name at another
// folder (a renamed folder, the Pi's own copy appearing over a shared one that runs, or going), or runs another folder
// or another plugin under a Chord name the scope would rebuild, or runs its folder under another Chord name;
// `ambiguous` for two claimants; Check again on a shadowed row `shadowed`; else the winner and the other claimants. A
// snapshot's index goes with the snapshot.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Plugin } from "@earendil-works/chord/plugins";
import type { PluginName, PluginPath } from "@earendil-works/p4/v1";
import type { AppliedFolder, AppliedIdentity } from "../src/applied-plugins.ts";
import { folderLocation } from "../src/plugin-files.ts";
import { readManifest } from "../src/plugin-manifest.ts";
import { type NameScope, pluginRows } from "../src/plugin-rows.ts";
import { type CandidateRead, judgeFolders, type OwnerLayer, type SelectionSnapshot } from "../src/plugin-selection.ts";
import { collected } from "./until.ts";

/** A folder `name` in `root` (its layer `layer`) whose manifest names `claims`, requiring `requires`. */
type Folder = {
	readonly name: string;
	readonly root: string;
	readonly claims: string | undefined;
	readonly layer?: OwnerLayer;
	readonly requires?: readonly string[];
};

/** The snapshot of `folders` judged, in order. */
function snapshotOf(folders: readonly Folder[]): SelectionSnapshot {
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

/** A record of `folders` running on the server. */
function running(...folders: readonly [string, string, string | null][]): AppliedIdentity {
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

const X = "acme.x" as PluginName;

/** `scope`'s kind: the winner's folder, or the refusal's why. */
function said(scope: NameScope | undefined): string {
	if (scope === undefined) return "unlisted";
	return scope.kind === "scope" ? `scope ${scope.winner.root}/${scope.winner.plugin}` : scope.why;
}

describe("lookups", () => {
	it("finds chosen rows by name, rows by Chord name and root, and the plugins requiring a name", () => {
		const rows = pluginRows(
			snapshotOf([
				{ name: "a", root: "/own", claims: "acme.a", layer: "own", requires: ["acme.c"] },
				{ name: "a", root: "/shared", claims: "acme.a", layer: "shared" },
				{ name: "b", root: "/own", claims: "acme.b", requires: ["acme.c"] },
				{ name: "bad", root: "/own", claims: undefined },
			]),
			{ kinds: {} },
		);
		assert.equal(rows.byName("acme.a" as PluginName)?.root, "/own");
		assert.equal(rows.byName("acme.bad" as PluginName), undefined);
		assert.equal(rows.byPath("a" as PluginPath)?.root, "/own", "the Chord name's winner, not its shadowed copy");
		assert.equal(rows.byPath("a" as PluginPath, "/shared")?.verdict.kind, "shadowed");
		assert.equal(rows.byPath("bad" as PluginPath)?.verdict.kind, "refused");
		assert.deepEqual(rows.neededBy("acme.c" as PluginName), ["acme.a", "acme.b"]);
		assert.deepEqual(rows.neededBy("acme.a" as PluginName), []);
		assert.equal(rows.location("b" as PluginPath)?.dir, "/own/b");
		assert.equal(rows.location("none" as PluginPath), undefined);
	});
});

describe("the index", () => {
	it("goes with its snapshot, whichever applied identities it was read with", async () => {
		// The snapshot and its lookups live only in this function: once it returns, nothing but the cache could hold it.
		const held = (() => {
			const snapshot = snapshotOf([{ name: "a", root: "/own", claims: "acme.a" }]);
			assert.equal(pluginRows(snapshot, { kinds: {} }).byName("acme.a" as PluginName)?.dir, "/own/a");
			assert.equal(
				pluginRows(snapshot, running(["a", "/own", "acme.a"])).byName("acme.a" as PluginName)?.dir,
				"/own/a",
			);
			return new WeakRef(snapshot);
		})();
		assert.equal(await collected([held]), true);
	});
});

describe("scopeOf", () => {
	it("takes the one folder holding the name when every kind runs it there or nowhere", () => {
		const snapshot = snapshotOf([{ name: "z", root: "/own", claims: X }]);
		assert.equal(said(pluginRows(snapshot, running(["z", "/own", X])).scopeOf(X)), "scope /own/z");
		assert.equal(said(pluginRows(snapshot, { kinds: {} }).scopeOf(X)), "scope /own/z");
	});

	it("refuses moved: z runs X, renamed on disk to a", () => {
		const snapshot = snapshotOf([{ name: "a", root: "/own", claims: X }]);
		assert.equal(said(pluginRows(snapshot, running(["z", "/own", X])).scopeOf(X)), "moved", "moved by name");
	});

	it("refuses moved both ways across the owner layers, on different paths and on the same path", () => {
		// The shared s runs X; an own o appears with X.
		const appeared = snapshotOf([
			{ name: "o", root: "/own", claims: X, layer: "own" },
			{ name: "s", root: "/shared", claims: X, layer: "shared" },
		]);
		assert.equal(said(pluginRows(appeared, running(["s", "/shared", X])).scopeOf(X)), "moved");
		// The same path: shared polls runs X, own polls appears with X.
		const samePath = snapshotOf([
			{ name: "polls", root: "/own", claims: X, layer: "own" },
			{ name: "polls", root: "/shared", claims: X, layer: "shared" },
		]);
		assert.equal(said(pluginRows(samePath, running(["polls", "/shared", X])).scopeOf(X)), "moved");
		// The own copy removed while it ran: the shared one would take over.
		const removed = snapshotOf([{ name: "polls", root: "/shared", claims: X, layer: "shared" }]);
		assert.equal(said(pluginRows(removed, running(["polls", "/own", X])).scopeOf(X)), "moved");
	});

	it("refuses moved by Chord path: shared polls runs acme.old, own polls naming acme.new appears", () => {
		const snapshot = snapshotOf([
			{ name: "polls", root: "/own", claims: "acme.new", layer: "own" },
			{ name: "polls", root: "/shared", claims: "acme.old", layer: "shared" },
		]);
		const rows = pluginRows(snapshot, running(["polls", "/shared", "acme.old"]));
		assert.equal(
			said(rows.scopeOf("acme.new" as PluginName)),
			"moved",
			"the Chord path the scope takes runs acme.old elsewhere",
		);
		assert.equal(said(rows.folderScope("polls" as PluginPath, "/own")), "moved");
	});

	it("refuses moved for a folder now serving another name than it runs", () => {
		const snapshot = snapshotOf([{ name: "z", root: "/own", claims: "acme.y" }]);
		assert.equal(said(pluginRows(snapshot, running(["z", "/own", X])).scopeOf("acme.y" as PluginName)), "moved");
	});

	it("refuses ambiguous for two claimants; a shared copy naming another plugin is that plugin's winner", () => {
		const two = snapshotOf([
			{ name: "a", root: "/own", claims: X },
			{ name: "b", root: "/own", claims: X },
		]);
		assert.equal(said(pluginRows(two, { kinds: {} }).scopeOf(X)), "ambiguous", "two claimants ambiguous");
		const shadowed = snapshotOf([
			{ name: "o", root: "/own", claims: "acme.y", layer: "own" },
			{ name: "s", root: "/shared", claims: X, layer: "shared" },
		]);
		assert.equal(said(pluginRows(shadowed, { kinds: {} }).scopeOf(X)), "scope /shared/s");
	});

	it("names the shadowed copy among the claimants of a scope, and refuses Check again on a shadowed row", () => {
		const snapshot = snapshotOf([
			{ name: "o", root: "/own", claims: X, layer: "own" },
			{ name: "s", root: "/shared", claims: X, layer: "shared" },
		]);
		const rows = pluginRows(snapshot, { kinds: {} });
		const scope = rows.scopeOf(X);
		assert.equal(said(scope), "scope /own/o");
		assert.deepEqual(scope.kind === "scope" ? scope.claimants.map(({ plugin }) => plugin) : [], ["s"]);
		assert.equal(said(rows.folderScope("s" as PluginPath, "/shared")), "shadowed");
	});

	it("refuses folderScope moved for the unnamed correction: z running X gone, a fixed to X", () => {
		const snapshot = snapshotOf([{ name: "a", root: "/own", claims: X }]);
		const rows = pluginRows(snapshot, running(["z", "/own", X], ["a", "/own", null]));
		assert.equal(said(rows.folderScope("a" as PluginPath, "/own")), "moved");
		assert.equal(
			said(pluginRows(snapshot, running(["a", "/own", null])).folderScope("a" as PluginPath, "/own")),
			"scope /own/a",
		);
		assert.equal(said(rows.folderScope("gone" as PluginPath, "/own")), "unlisted");
	});

	it("refuses moved for a folder some kind runs under another Chord name (its link renamed), named now or not", () => {
		const snapshot = snapshotOf([{ name: "a", root: "/own", claims: X }]);
		// Every kind runs the same folder as `old`, which served no name: a build of `a` would leave `old` running.
		const renamed: AppliedIdentity = {
			kinds: { worker: [{ plugin: "old" as PluginPath, root: "/own", dir: "/own/a", name: null }] },
		};
		const rows = pluginRows(snapshot, renamed);
		assert.equal(said(rows.scopeOf(X)), "moved", "the named winner");
		assert.equal(said(rows.folderScope("a" as PluginPath, "/own")), "moved", "the folder alone");
		// A single-file plugin's folder is its whole root, which every single file there shares: left out.
		const files = {
			...snapshot,
			verdicts: snapshot.verdicts.map((verdict) => ({
				...verdict,
				candidate: { ...verdict.candidate, plugin: { ...verdict.candidate.plugin, layout: "file" as const } },
			})),
		};
		assert.equal(said(pluginRows(files, renamed).folderScope("a" as PluginPath, "/own")), "scope /own/a");
	});

	it("a copy refused for a reserved name claims nothing: the shipped plugin is the name's scope", () => {
		const snapshot = snapshotOf([
			{ name: "notes", root: "/shipped", claims: "pi.notes" },
			{ name: "copy", root: "/own", claims: "pi.notes" },
		]);
		const candidates = snapshot.verdicts.map((v) => v.candidate);
		const shipped = candidates[0]!;
		const verdicts = judgeFolders([{ ...shipped, root: { ...shipped.root, origin: "earendil" } }, candidates[1]!]);
		const rows = pluginRows(
			{ ...snapshot, verdicts, rows: snapshot.rows.map((r, i) => ({ ...r, verdict: verdicts[i]!.verdict })) },
			running(["notes", "/shipped", "pi.notes"]),
		);
		const name = "pi.notes" as PluginName;
		assert.equal(rows.byName(name)?.plugin, "notes");
		assert.equal(said(rows.scopeOf(name)), "scope /shipped/notes");
	});
});
