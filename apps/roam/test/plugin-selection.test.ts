// Pi Roam's judgement of the plugins discovery found (`src/plugin-selection.ts`): the rules in their order (a single
// file, no manifest, a bad one, a reserved name, the Pi's own copy shadowing the shared one, a duplicate, a maker
// naming another plugin, another bad field), a copied built-in reading "reserved" and a renamed one the maker's
// mismatch; duplicates refused in every order; a folder whose manifest can't be read keeping its last claim while it is
// found; roots matched by their real paths, a missing one matched once made, a plugin under none never taken for
// shipped.

import assert from "node:assert/strict";
import fs, { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import type { Discovery, Plugin } from "@earendil-works/chord/plugins";
import type { PluginName, PluginOrigin } from "@earendil-works/pi-roam/v1";
import { readManifest } from "../src/plugin-manifest.ts";
import {
	type CandidateRead,
	judgeFolders,
	type OwnerLayer,
	PluginSelection,
	type SelectionRoot,
} from "../src/plugin-selection.ts";
import { collected } from "./until.ts";

/** The origin of a plugin of the sources' root: none is configured here. */
const NO_SOURCES_ROOT = (): never => assert.fail("no root here gives its plugins' origins one by one");

/** Chord's record of plugin `name` in `root` (a folder of its own unless `layout` says a file). */
function chordPlugin(name: string, root: string, layout: "directory" | "file" = "directory"): Plugin {
	const dir = layout === "file" ? root : `${root}/${name}`;
	return {
		name,
		dir,
		root,
		repo: dir,
		required: false,
		layout,
		facets: { server: `${dir}/server.ts` },
		package: undefined,
	};
}

/** A candidate of `name` in a root of `origin` and `layer`, its manifest the JSON of `fields` and its maker `maker`. */
function candidate(
	name: string,
	options: {
		readonly root?: string;
		readonly origin?: PluginOrigin;
		readonly layer?: OwnerLayer;
		readonly manifest?: Record<string, unknown> | "missing" | "too_large";
		readonly maker?: string | "missing" | "too_large";
		readonly lastClaim?: string;
		readonly layout?: "directory" | "file";
	} = {},
): CandidateRead {
	const origin = options.origin ?? "yours";
	const manifest = options.manifest ?? { name: `acme.${name}`, version: "1.0.0", title: name, description: "x" };
	return {
		plugin: chordPlugin(name, options.root ?? "/root", options.layout),
		root: { origin, required: false, layer: options.layer },
		manifest:
			manifest === "missing"
				? { kind: "missing" }
				: manifest === "too_large"
					? { kind: "unshown", why: "too_large" }
					: readManifest(JSON.stringify(manifest), origin, "9.9.9"),
		maker:
			options.maker === "missing" || options.maker === undefined
				? { kind: "missing" }
				: options.maker === "too_large"
					? { kind: "too_large" }
					: { kind: "name", name: options.maker },
		lastClaim: options.lastClaim as PluginName | undefined,
		docs: { readme: false, changelog: false },
	};
}

/** Each verdict of `candidates`, as `kind` and its reason or what shadows it. */
function verdicts(candidates: readonly CandidateRead[]): string[] {
	return judgeFolders(candidates).map(({ verdict }) =>
		verdict.kind === "refused"
			? `refused: ${verdict.reason}`
			: verdict.kind === "shadowed"
				? `shadowed by ${verdict.by.kind === "row" ? `${verdict.by.root}/${verdict.by.plugin}` : verdict.by.path}`
				: "chosen",
	);
}

describe("the rules, in order", () => {
	it("refuses a single file, a missing manifest, an unreadable one, a nameless one", () => {
		assert.deepEqual(
			verdicts([
				candidate("file", { layout: "file" }),
				candidate("none", { manifest: "missing" }),
				candidate("large", { manifest: "too_large" }),
				candidate("nameless", { manifest: { title: "x" } }),
			]),
			[
				"refused: a plugin needs a folder with plugin.json",
				"refused: no plugin.json: every plugin folder needs one (name, title, description)",
				"refused: plugin.json: larger than 16 KiB",
				"refused: plugin.json: name: missing",
			],
		);
	});

	it("reads a copied built-in as reserved before its missing version, a renamed one as the maker's mismatch", () => {
		const copied = { name: "pi.notes", title: "Notes", description: "Notebooks." };
		assert.deepEqual(verdicts([candidate("my-notes", { manifest: copied, maker: "pi.notes" })]), [
			`refused: plugin.json: "pi.notes" is reserved for Pi Roam's shipped plugins: name it after yourself (acme.notes)`,
		]);
		const renamed = { ...copied, name: "ana.notes" };
		assert.deepEqual(verdicts([candidate("my-notes", { manifest: renamed, maker: "pi.notes" })]), [
			'refused: plugin.ts names "pi.notes", plugin.json "ana.notes": make them the same',
		]);
		assert.deepEqual(verdicts([candidate("my-notes", { manifest: renamed, maker: "ana.notes" })]), [
			"refused: plugin.json: version: missing (every plugin outside Pi Roam's own has one)",
		]);
		assert.deepEqual(
			verdicts([candidate("my-notes", { manifest: { ...renamed, version: "0.1.0" }, maker: "ana.notes" })]),
			["chosen"],
		);
	});

	it("takes a shipped plugin's reserved name and its maker's, and refuses a maker past its bound", () => {
		const notes = { name: "pi.notes", title: "Notes", description: "Notebooks." };
		assert.deepEqual(verdicts([candidate("notes", { origin: "earendil", manifest: notes, maker: "pi.notes" })]), [
			"chosen",
		]);
		assert.deepEqual(verdicts([candidate("big", { maker: "too_large" })]), [
			"refused: plugin.ts: larger than 16 KiB",
		]);
	});

	it("quotes a maker's literal cut to 128 characters", () => {
		const long = `acme.${"x".repeat(200)}`;
		const [reason] = verdicts([candidate("long", { maker: long })]);
		assert.equal(
			reason,
			`refused: plugin.ts names "${long.slice(0, 128)}…", plugin.json "acme.long": make them the same`,
		);
	});

	it("keeps a readable manifest's warnings on a folder refused for another rule (its maker's name)", () => {
		const [judged] = judgeFolders([
			candidate("polls", {
				manifest: { name: "acme.polls", version: "1.0.0", title: "Polls", description: "X", future: 1 },
				maker: "acme.other",
			}),
		]);
		assert.equal(judged?.verdict.kind, "refused");
		assert.deepEqual(judged?.warnings, ['unknown field "future"']);
	});
});

describe("duplicates", () => {
	const polls = { name: "acme.polls", version: "1.0.0", title: "Polls", description: "x" };

	it("refuses every folder claiming a taken name, in any order of roots and paths", () => {
		const a = candidate("a", { root: "/one", manifest: polls });
		const b = candidate("b", { root: "/two", manifest: polls });
		const c = candidate("c", { root: "/one", manifest: polls });
		for (const order of [
			[a, b, c],
			[c, b, a],
			[b, a, c],
		]) {
			for (const verdict of verdicts(order))
				assert.match(verdict, /^refused: plugin\.json: "acme\.polls" is also claimed by /);
		}
	});

	it("counts a folder whose manifest can't be read by its last claim", () => {
		assert.deepEqual(
			verdicts([
				candidate("old", { manifest: "missing", lastClaim: "acme.polls" }),
				candidate("new", { manifest: polls }),
			]),
			[
				"refused: no plugin.json: every plugin folder needs one (name, title, description)",
				'refused: plugin.json: "acme.polls" is also claimed by /root/old: remove or rename one of them',
			],
		);
	});

	it("lets no copy of a reserved name contend with the shipped one, nor claim the name", () => {
		const notes = { name: "pi.notes", title: "Notes", description: "Notebooks." };
		assert.deepEqual(
			judgeFolders([
				candidate("notes", { root: "/shipped", origin: "earendil", manifest: notes }),
				candidate("notes", { root: "/own", manifest: notes }),
			]).map(({ claim }) => claim),
			["pi.notes", undefined],
			"the reserved copy claims nothing",
		);
		assert.deepEqual(
			verdicts([
				candidate("notes", { root: "/shipped", origin: "earendil", manifest: notes }),
				candidate("notes", { root: "/own", manifest: notes }),
			]),
			[
				"chosen",
				`refused: plugin.json: "pi.notes" is reserved for Pi Roam's shipped plugins: name it after yourself (acme.notes)`,
			],
		);
	});
});

describe("specificity: the Pi's own copy over the shared one", () => {
	const polls = { name: "acme.polls", version: "1.0.0", title: "Polls", description: "x" };

	it("shadows the shared copy, never a problem or a refusal, and the own one is chosen", () => {
		assert.deepEqual(
			verdicts([
				candidate("polls-own", { root: "/own", layer: "own", manifest: polls }),
				candidate("polls", { root: "/shared", layer: "shared", manifest: polls }),
			]),
			["chosen", "shadowed by /own/polls-own"],
		);
	});

	it("keeps the shared copy shadowed when the own copy is refused or unreadable with a last claim", () => {
		assert.deepEqual(
			verdicts([
				candidate("o", { root: "/own", layer: "own", manifest: polls, maker: "acme.other" }),
				candidate("s", { root: "/shared", layer: "shared", manifest: polls }),
			]),
			['refused: plugin.ts names "acme.other", plugin.json "acme.polls": make them the same', "shadowed by /own/o"],
		);
		assert.deepEqual(
			verdicts([
				candidate("o", { root: "/own", layer: "own", manifest: "missing", lastClaim: "acme.polls" }),
				candidate("s", { root: "/shared", layer: "shared", manifest: polls }),
			])[1],
			"shadowed by /own/o",
		);
	});

	it("refuses two own copies and two shared copies, the shared one shadowed by the first own", () => {
		const judged = verdicts([
			candidate("a", { root: "/own", layer: "own", manifest: polls }),
			candidate("b", { root: "/own", layer: "own", manifest: polls }),
			candidate("s", { root: "/shared", layer: "shared", manifest: polls }),
		]);
		assert.match(judged[0]!, /is also claimed by \/own\/b/);
		assert.match(judged[1]!, /is also claimed by \/own\/a/);
		assert.equal(judged[2], "shadowed by /own/a");
		const shared = verdicts([
			candidate("a", { root: "/shared", layer: "shared", manifest: polls }),
			candidate("b", { root: "/shared", layer: "shared", manifest: polls }),
		]);
		for (const verdict of shared) assert.match(verdict, /is also claimed by/);
	});

	it("refuses an owner copy beside an installed one: specificity is between the two owner roots only", () => {
		for (const verdict of verdicts([
			candidate("a", { root: "/installed", origin: "installed", manifest: polls }),
			candidate("b", { root: "/own", layer: "own", manifest: polls }),
		]))
			assert.match(verdict, /is also claimed by/);
	});
});

describe("PluginSelection", () => {
	let scratch: string;

	before(async () => {
		scratch = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-selection-")));
	});

	after(async () => {
		await rm(scratch, { recursive: true, force: true });
	});

	/** A plugin folder `name` under `root`, its manifest `text` (none when `undefined`). */
	async function folder(root: string, name: string, text: string | undefined): Promise<Plugin> {
		await mkdir(join(root, name), { recursive: true });
		await writeFile(join(root, name, "server.ts"), "export {};\n");
		if (text !== undefined) await writeFile(join(root, name, "plugin.json"), text);
		else await rm(join(root, name, "plugin.json"), { force: true });
		return { ...chordPlugin(name, root), dir: join(root, name), facets: { server: join(root, name, "server.ts") } };
	}

	/** A discovery of `plugins`. */
	const discovery = (...plugins: Plugin[]): Discovery => ({ plugins, shadowed: [], problems: [] });

	const polls = JSON.stringify({ name: "acme.polls", version: "1.0.0", title: "Polls", description: "x" });

	it("keeps an unreadable folder's claim across bad saves while it is found, not for another folder or root", async () => {
		const root = join(scratch, "claims");
		const roots: SelectionRoot[] = [
			{ path: root, origin: "yours", required: false, layer: undefined, installed: false },
		];
		const selection = new PluginSelection(roots, NO_SOURCES_ROOT, "9.9.9");
		const z = await folder(root, "z", polls);
		const first = await selection.judge(discovery(z), context);
		assert.equal(first.verdicts[0]?.verdict.kind, "chosen");
		selection.adopt(first);
		for (const save of ["{", "", '{"name":']) {
			await writeFile(join(z.dir, "plugin.json"), save);
			const a = await folder(root, "a", polls);
			const judged = await selection.judge(discovery(a, z), context);
			selection.adopt(judged);
			assert.match(
				judged.rows[0]?.verdict.kind === "refused" ? judged.rows[0].verdict.reason : "",
				/is also claimed by .*\/z/,
				`a stays refused while z's manifest reads ${JSON.stringify(save)}`,
			);
		}
		// Another folder at z's place in another root starts with no claim.
		const elsewhere = { ...z, root: join(scratch, "other-root") };
		const a = await folder(root, "a", polls);
		const fresh = await selection.judge(discovery(a, elsewhere), context);
		assert.equal(fresh.rows[0]?.verdict.kind, "chosen");
	});

	it("lists each copy Chord shadowed in a stack, by the row that shadows it or the broken folder's path, claiming nothing", async () => {
		const own = join(scratch, "stack-own");
		const shared = join(scratch, "stack-shared");
		const roots: SelectionRoot[] = [
			{ path: own, origin: "yours", required: false, layer: "own", installed: false },
			{ path: shared, origin: "yours", required: false, layer: "shared", installed: false },
		];
		const selection = new PluginSelection(roots, NO_SOURCES_ROOT, "9.9.9");
		const winner = await folder(own, "polls", polls.replace("acme.polls", "acme.votes"));
		const copy = await folder(shared, "polls", polls);
		const broken = await folder(shared, "tally", polls.replace("acme.polls", "acme.tally"));
		const judged = await selection.judge(
			{
				plugins: [winner],
				shadowed: [
					{ plugin: copy, by: winner.dir },
					{ plugin: broken, by: join(own, "tally") },
				],
				problems: [],
			},
			context,
		);
		assert.deepEqual(
			judged.rows.map((row) => [row.plugin, row.root, row.verdict]),
			[
				["polls", own, { kind: "chosen" }],
				["polls", shared, { kind: "shadowed", by: { kind: "row", plugin: "polls", root: own } }],
				["tally", shared, { kind: "shadowed", by: { kind: "problem", path: join(own, "tally") } }],
			],
		);
		assert.equal(judged.rows[1]?.manifest?.name, "acme.polls", "its own manifest, read for its row");
		assert.deepEqual(judged.rows[1]?.warnings, [`shadowed by ${winner.dir}, which is another plugin: "acme.votes"`]);
		assert.deepEqual(
			judged.verdicts.map(({ claim }) => claim),
			["acme.votes", undefined, undefined],
			"a shadowed copy claims no name",
		);
		assert.equal(judged.locations.get(copy)?.dir, copy.dir, "its files' location kept for its view");
	});

	it("keeps the claims of the judgement adopted, never of one whose discovery wasn't installed", async () => {
		const root = join(scratch, "adopted");
		const roots: SelectionRoot[] = [
			{ path: root, origin: "yours", required: false, layer: undefined, installed: false },
		];
		const selection = new PluginSelection(roots, NO_SOURCES_ROOT, "9.9.9");
		const z = await folder(root, "z", polls);
		selection.adopt(await selection.judge(discovery(z), context));
		// A judgement of z renamed, its discovery refused (or its call cancelled): not adopted.
		await writeFile(join(z.dir, "plugin.json"), polls.replace("acme.polls", "acme.votes"));
		await selection.judge(discovery(z), context);
		await writeFile(join(z.dir, "plugin.json"), "{");
		const votes = await folder(root, "v", polls.replace("acme.polls", "acme.votes"));
		const polled = await folder(root, "p", polls);
		const judged = await selection.judge(discovery(z, votes, polled), context);
		const kinds = judged.rows.map((row) => [row.plugin, row.verdict.kind]);
		assert.deepEqual(
			kinds,
			[
				["z", "refused"],
				["v", "chosen"],
				["p", "refused"],
			],
			"z still claims the adopted judgement's name",
		);
	});

	it("reads a few folders at a time, one file each: a root of many plugins never holds a descriptor per plugin", async () => {
		const root = join(scratch, "many");
		const roots: SelectionRoot[] = [
			{ path: root, origin: "yours", required: false, layer: undefined, installed: false },
		];
		const plugins: Plugin[] = [];
		for (let at = 0; at < 40; at++)
			plugins.push(await folder(root, `p${at}`, polls.replace("acme.polls", `acme.p${at}`)));
		// The reader's descriptors, counted while open: `node:fs/promises` patched, synced to its named exports.
		const open = fs.open;
		let held = 0;
		let most = 0;
		fs.open = async (...args: Parameters<typeof open>) => {
			const handle = await open(...args);
			most = Math.max(most, ++held);
			const close = handle.close.bind(handle);
			handle.close = async () => {
				held--;
				await close();
			};
			return handle;
		};
		syncBuiltinESMExports();
		try {
			const judged = await new PluginSelection(roots, NO_SOURCES_ROOT, "9.9.9").judge(
				discovery(...plugins),
				context,
			);
			assert.deepEqual(
				judged.rows.map(({ plugin }) => plugin),
				plugins.map(({ name }) => name),
				"in discovery's order",
			);
		} finally {
			fs.open = open;
			syncBuiltinESMExports();
		}
		assert.ok(most <= 8, `at most eight descriptors at once, ${most} were`);
	});

	it("reads an installed root's plugins once, by Chord's record of each, and keeps nothing once the record is gone", async () => {
		const root = join(scratch, "installed");
		const roots: SelectionRoot[] = [
			{ path: root, origin: "earendil", required: true, layer: undefined, installed: true },
		];
		const selection = new PluginSelection(roots, NO_SOURCES_ROOT, "9.9.9");
		const shipped = JSON.stringify({ name: "pi.notes", title: "Notes", description: "x" });
		const held = await (async () => {
			const notes = await folder(root, "notes", shipped);
			assert.equal((await selection.judge(discovery(notes), context)).rows[0]?.manifest?.title, "Notes");
			// An upgrade changes an installed root's files, and restarts: until then its records are read once.
			await writeFile(join(notes.dir, "plugin.json"), shipped.replace('"Notes"', '"Changed"'));
			assert.equal(
				(await selection.judge(discovery(notes), context)).rows[0]?.manifest?.title,
				"Notes",
				"read once",
			);
			const again = { ...notes };
			assert.equal(
				(await selection.judge(discovery(again), context)).rows[0]?.manifest?.title,
				"Changed",
				"another record is read",
			);
			return new WeakRef(notes);
		})();
		assert.equal(await collected([held]), true, "nothing kept for a record gone");
	});

	it("matches roots by real path: a root behind a link, one made later; a plugin under none is not shipped", async () => {
		const real = join(scratch, "real");
		await mkdir(real);
		const linked = join(scratch, "linked");
		await symlink(real, linked);
		const later = join(scratch, "later");
		const notes = JSON.stringify({ name: "pi.notes", title: "Notes", description: "x" });
		const selection = new PluginSelection(
			[
				{ path: linked, origin: "earendil", required: true, layer: undefined, installed: false },
				{ path: later, origin: "yours", required: false, layer: "own", installed: false },
			],
			NO_SOURCES_ROOT,
			"9.9.9",
		);
		const shipped = await folder(real, "notes", notes);
		const [row] = (await selection.judge(discovery(shipped), context)).rows;
		assert.equal(row?.origin, "earendil");
		assert.equal(row?.rootRequired, true);
		assert.equal(row?.manifest?.version, "9.9.9");
		const own = await folder(later, "mine", polls);
		const [made] = (await selection.judge(discovery(own), context)).rows;
		assert.equal(made?.origin, "yours");
		const stray = await folder(join(scratch, "stray"), "notes", notes);
		const [unknown] = (await selection.judge(discovery(stray), context)).rows;
		assert.equal(unknown?.origin, "yours");
		assert.equal(unknown?.verdict.kind, "refused", "a copy under no configured root is never taken for shipped");
	});

	it("takes the origin of a plugin of the sources' root from its link, one plugin at a time", async () => {
		const sources = join(scratch, "plugin-sources");
		const origins = new Map([
			["npm-polls-aaaaaaaaaaaaa", "installed" as const],
			["dir-mine-bbbbbbbbbbbbb", "yours" as const],
		]);
		const selection = new PluginSelection(
			[{ path: sources, origin: "per_plugin", required: false, layer: undefined, installed: false }],
			(plugin) => origins.get(plugin.name) ?? assert.fail(`no link ${plugin.name}`),
			"9.9.9",
		);
		const installed = await folder(sources, "npm-polls-aaaaaaaaaaaaa", polls);
		const mine = await folder(
			sources,
			"dir-mine-bbbbbbbbbbbbb",
			JSON.stringify({ name: "acme.mine", title: "Mine", description: "x" }),
		);
		const rows = (await selection.judge(discovery(installed, mine), context)).rows;
		assert.deepEqual(
			rows.map((row) => [row.plugin, row.origin]),
			[
				["npm-polls-aaaaaaaaaaaaa", "installed"],
				["dir-mine-bbbbbbbbbbbbb", "yours"],
			],
		);
	});
});
