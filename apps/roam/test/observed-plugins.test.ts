// The one plugins component the base calls (`src/observed-plugins.ts`), over Chord's real one and plugin folders of the
// test's own, its discoveries judged by the selection's hook: after a call that discovered, the installed discovery's
// judgement reaches its followers as rows, an unchanged one publishes nothing, a manifest-only edit publishes; a first
// use whose discovery can't be judged fails, a later refused discovery keeps the last rows; a kind's first set is its
// baseline of what runs, also from a step whose reload throws, named only by a judgement of the files it was built from
// (its take discovers first; none taken while that discovery is refused); nothing is taken, recorded or told after the
// close; a folder found under a renamed link is moved while its old Chord name runs; the page's first web set tells its
// failed builds once; the marks are followed through a watch; a base file counts as changed only when its code did (a
// comment or a type alone is no change), and the marks show an apply's comparison though Chord's list did not change (a
// code edit after a comment-only one, and back), the same marks not published again; a scoped apply's judgement is
// taken as an apply's.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, realpath, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { type Context, BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import { createPlugins, type Discovery, type RolloutStep } from "@earendil-works/chord/plugins";
import { checkValue, type PluginMarks, PluginRow } from "@earendil-works/pi-roam/v1";
import type { DiscoveryRows } from "@earendil-works/pi-roam/v1/server";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { BaseCodeChanges, codeOf } from "../src/base-code-changes.ts";
import { ObservedPlugins } from "../src/observed-plugins.ts";
import { PluginFailures } from "../src/plugin-failures.ts";
import { PluginSelection, type SelectionSnapshot } from "../src/plugin-selection.ts";
import { SelectionHook, type SelectionInputs } from "../src/selection-hook.ts";
import { recording } from "./observer.ts";
import { eventually } from "./until.ts";

/** The origin of a plugin of the sources' root: none is configured here. */
const NO_SOURCES_ROOT = (): never => assert.fail("no root here gives its plugins' origins one by one");

let root: string;
let failures: PluginFailures;
let plugins: ObservedPlugins;
/** The code comparison `plugins` hashes base records with. */
let code: BaseCodeChanges;

/** Writes plugin folder `name` under the root: its manifest (with `fields`) and its facet `file`. */
async function pluginFolder(name: string, file: string, fields: Record<string, unknown> = {}): Promise<void> {
	await mkdir(join(root, name), { recursive: true });
	const manifest = {
		name: `acme.${name}`,
		version: "1.0.0",
		title: name,
		description: `The ${name} plugin.`,
		...fields,
	};
	await writeFile(join(root, name, "plugin.json"), JSON.stringify(manifest));
	await writeFile(join(root, name, file), `export const ${name} = 1;\n`);
}

/** The observed component over a fresh Chord component of the root, its discoveries judged by `selection`'s hook. */
function observed(selection: PluginSelection, codeChanges = new BaseCodeChanges()): ObservedPlugins {
	const hook = new SelectionHook(selection, NOTHING_SWITCHED);
	return new ObservedPlugins(
		createPlugins(
			{
				roots: [{ path: root, required: false }],
				select: hook.select,
				kinds: {
					server: { platform: "node", hostPackages: [] },
					worker: { platform: "node", hostPackages: [] },
					web: { platform: "browser", hostPackages: [] },
				},
				onError: () => {},
			},
			context,
		),
		failures,
		hook,
		codeChanges,
	);
}

/** No switch set: every plugin on by its default. */
const NOTHING_SWITCHED: SelectionInputs = {
	denied: new Map(),
	file: { off: new Map(), on: new Map() },
	switches: new Map(),
};

/** The root's selection: its plugins someone's own. */
function selectionOf(): PluginSelection {
	return new PluginSelection(
		[{ path: root, origin: "yours", required: false, layer: undefined, installed: false }],
		NO_SOURCES_ROOT,
		"9.9.9",
	);
}

beforeEach(async () => {
	root = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-observed-")));
	await pluginFolder("alpha", "server.ts");
	await pluginFolder("beta", "web.tsx");
	// Keep the fixture writes before the watcher starts, including on sub-millisecond file systems.
	await new Promise((resolve) => setTimeout(resolve, 20));
	failures = new PluginFailures();
	code = new BaseCodeChanges();
	plugins = observed(selectionOf(), code);
});

afterEach(async () => {
	plugins.close();
	await rm(root, { recursive: true, force: true });
});

/** The rows' Chord names with their manifests' titles and verdicts. */
function shown(rows: DiscoveryRows) {
	return rows.plugins.map(({ plugin, manifest, verdict }) => [plugin, manifest?.title ?? null, verdict.kind]);
}

describe("the observed plugins component", () => {
	it("publishes the first discovery's judged rows, a web-only plugin included, once judged after the first use", async () => {
		const observer = recording<DiscoveryRows>();
		const attached = await plugins.discoveryRows.attach(observer, context);
		assert.deepEqual(attached?.value, { plugins: [], problems: [] });
		await plugins.scripts("server", context);
		assert.deepEqual(observer.values.map(shown), [
			[
				["alpha", "alpha", "chosen"],
				["beta", "beta", "chosen"],
			],
		]);
		const [alpha] = observer.values[0]!.plugins;
		assert.deepEqual(alpha, {
			plugin: "alpha",
			root,
			rootRequired: false,
			dir: join(root, "alpha"),
			facets: ["server"],
			origin: "yours",
			manifest: {
				name: "acme.alpha",
				version: "1.0.0",
				title: "alpha",
				description: "The alpha plugin.",
				icon: null,
				requires: [],
				default: "on",
			},
			warnings: [],
			docs: { readme: false, changelog: false },
			verdict: { kind: "chosen" },
			switch: { kind: "free", on: true, from: "default" },
		});
		assert.equal(plugins.rows().byName(ids.plugin("acme.alpha"))?.plugin, "alpha");
	});

	it("publishes a plugin added since at the next build, and nothing for a build that found the same plugins", async () => {
		await plugins.scripts("server", context);
		const observer = recording<DiscoveryRows>();
		await plugins.discoveryRows.attach(observer, context);
		await plugins.build([], context);
		assert.equal(observer.values.length, 0);
		await pluginFolder("gamma", "server.ts");
		await plugins.build([], context);
		assert.deepEqual(
			observer.values.map(({ plugins: rows }) => rows.map(({ plugin }) => plugin)),
			[["alpha", "beta", "gamma"]],
		);
	});

	it("publishes a manifest-only edit: the same paths, another title", async () => {
		await plugins.scripts("server", context);
		const observer = recording<DiscoveryRows>();
		await plugins.discoveryRows.attach(observer, context);
		await writeFile(
			join(root, "alpha", "plugin.json"),
			JSON.stringify({ name: "acme.alpha", version: "1.0.0", title: "Alpha", description: "The alpha plugin." }),
		);
		await eventually(
			async () => {
				await plugins.build([], context);
				return observer.values.at(-1);
			},
			(rows) => rows !== undefined && shown(rows)[0]![1] === "Alpha",
		);
	});

	it("gives every row in the shape 1.12.0 released, where its requirements come from apart", async () => {
		const source = { "acme.base": { source: "npm:@acme/base", atLeast: "1.2.0" } };
		await pluginFolder("gamma", "server.ts", { requires: ["acme.base"], requiresFrom: source });
		await plugins.scripts("server", context);
		const { all, requiresFrom } = plugins.rows();
		// A plugin of 1.12.0 holds such a row against its own copy of the schema, which takes no field it doesn't know.
		for (const row of all) assert.equal(checkValue(PluginRow, row), undefined, row.plugin);
		const from = [{ plugin: "acme.base", source: "npm:@acme/base", atLeast: "1.2.0" }];
		assert.deepEqual(requiresFrom(all.find(({ plugin }) => plugin === "gamma")!), from);
		assert.deepEqual(requiresFrom(all.find(({ plugin }) => plugin === "alpha")!), []);
		assert.deepEqual(plugins.discoveryRows.value.requiresFrom, [{ plugin: "gamma", root, from }]);
	});

	it("takes a scoped apply's judgement as an apply's: its discovery's rows published, only the plugin it took shipped", async () => {
		await plugins.scripts("server", context);
		const observer = recording<DiscoveryRows>();
		await plugins.discoveryRows.attach(observer, context);
		await pluginFolder("gamma", "server.ts");
		await pluginFolder("delta", "server.ts");
		const shipped: string[][] = [];
		// What the rows said as the step ran: a scoped apply's judgement is taken before any host reloads.
		const rowsAtReload: string[][] = [];
		const step: RolloutStep = {
			name: "server",
			kinds: ["server"],
			reload: async (built) => {
				shipped.push(built.facets.map(({ plugin }) => plugin));
				rowsAtReload.push(plugins.discoveryRows.value.plugins.map(({ plugin }) => plugin));
				return { hosts: [] };
			},
		};
		await plugins.applyOnly((name) => name === "gamma", [step], context);
		assert.deepEqual(shipped, [["gamma"]]);
		assert.deepEqual(rowsAtReload, [["alpha", "beta", "delta", "gamma"]]);
		assert.deepEqual(
			observer.values.at(-1)?.plugins.map(({ plugin }) => plugin),
			["alpha", "beta", "delta", "gamma"],
		);
		assert.deepEqual(
			plugins.current("server")?.map(({ plugin }) => plugin.name),
			["alpha", "gamma"],
		);
	});

	it("takes a kind's first set as its baseline of what runs, named by the manifests", async () => {
		await plugins.scripts("server", context);
		assert.deepEqual(plugins.applied.value.kinds.server, [
			{ plugin: "alpha", root, dir: join(root, "alpha"), name: "acme.alpha" },
		]);
		assert.equal(plugins.applied.value.kinds.web, undefined);
	});

	it("tells the page's first web set's failed builds once, with the build's errors", async () => {
		await mkdir(join(root, "broken"));
		await writeFile(
			join(root, "broken", "plugin.json"),
			JSON.stringify({ name: "broken", version: "1.0.0", title: "Broken", description: "Its build fails." }),
		);
		await writeFile(join(root, "broken", "web.tsx"), "export const broken = ;\n");
		await plugins.scripts("web", context);
		const shownFailures = failures.followed.value.map(({ host, failed }) => ({
			host,
			plugins: failed.map(({ plugin }) => plugin),
		}));
		assert.deepEqual(shownFailures, [{ host: { kind: "web" }, plugins: ["broken"] }]);
		assert.match(failures.followed.value[0]?.failed[0]?.lines[0] ?? "", /web\.tsx:1:\d+: /);
		const before = failures.followed.value;
		await plugins.scripts("web", context);
		assert.equal(failures.followed.value, before);
	});

	it("follows the marks through a watch: a saved plugin file turns dirty", async () => {
		await plugins.scripts("server", context);
		const observer = recording<PluginMarks>();
		const attached = await plugins.marks(observer, context);
		assert.deepEqual(attached?.value.dirty, []);
		await writeFile(join(root, "alpha", "server.ts"), "export const alpha = 2;\n");
		await eventually(
			() => observer.values.at(-1)?.dirty ?? [],
			(dirty) => dirty.includes(ids.pluginPath("alpha")),
		);
		attached?.detach();
	});
});

/** An apply as the apply path makes it: Chord's rollout, then its one comparison of the base files' code. */
async function applied(over: ObservedPlugins): Promise<string[]> {
	await over.apply([], context);
	return over.changedBaseNow();
}

/** A selection whose judgements wait for the test: each `judge` call waits for the release of its turn. */
class HeldSelection extends PluginSelection {
	readonly turns: { readonly discovery: Discovery; release: (fail?: Error) => void }[] = [];

	override judge(discovery: Discovery, ctx: Context): Promise<SelectionSnapshot> {
		const { promise, resolve } = Promise.withResolvers<Error | undefined>();
		this.turns.push({ discovery, release: (fail) => resolve(fail) });
		return promise.then((fail) => {
			if (fail !== undefined) throw fail;
			return super.judge(discovery, ctx);
		});
	}
}

describe("judgements", () => {
	it("fails the first use when its discovery can't be judged, and keeps the last rows when a later one is refused", async (t) => {
		// The next judgement fails with `failing`, once.
		let failing: Error | undefined = new Error("out of descriptors");
		const judge = PluginSelection.prototype.judge;
		t.mock.method(
			PluginSelection.prototype,
			"judge",
			function (this: PluginSelection, ...args: Parameters<typeof judge>) {
				const fail = failing;
				failing = undefined;
				return fail === undefined ? judge.apply(this, args) : Promise.reject(fail);
			},
		);
		await assert.rejects(
			plugins.scripts("server", context),
			/pi-roam: the plugins could not be read: out of descriptors/,
		);
		await pluginFolder("gamma", "server.ts");
		await plugins.build([], context);
		assert.deepEqual(
			shown(plugins.discoveryRows.value).map(([plugin]) => plugin),
			["alpha", "beta", "gamma"],
		);
		failing = new Error("later failure");
		await pluginFolder("delta", "server.ts");
		await assert.rejects(plugins.build([], context), /later failure/);
		assert.deepEqual(
			shown(plugins.discoveryRows.value).map(([plugin]) => plugin),
			["alpha", "beta", "gamma"],
			"a refused discovery keeps the last rows",
		);
	});

	it("takes nothing after the close: a judgement still held then publishes no rows", async () => {
		const selection = new HeldSelection(
			[{ path: root, origin: "yours", required: false, layer: undefined, installed: false }],
			NO_SOURCES_ROOT,
			"9.9.9",
		);
		const held = observed(selection);
		const first = held.build([], context);
		await eventually(
			() => selection.turns.length,
			(turns) => turns === 1,
		);
		held.close();
		selection.turns[0]!.release();
		await first.catch(() => {});
		assert.deepEqual(held.discoveryRows.value.plugins, [], "no rows taken after the close");
	});
});

describe("the base code", () => {
	let base: string;
	let file: string;

	/** Records `file` as a base read it now (its bytes' hash), and waits until its code is hashed too. */
	const record = async () => {
		const hash = createHash("sha256")
			.update(await readFile(file))
			.digest("hex");
		const before = code.records;
		await plugins.watchBase(new Map([[file, hash]]));
		await eventually(
			() => code.records,
			(records) => records > before,
		);
	};

	beforeEach(async () => {
		base = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-observed-base-")));
		file = join(base, "code.ts");
		await writeFile(
			file,
			'import { helper } from "./helper.ts";\n// Doubles.\nexport function double(value: number): number {\n\treturn helper(value) * 2;\n}\n',
		);
	});

	afterEach(async () => {
		await rm(base, { recursive: true, force: true });
	});

	it("names nothing for an edit of a comment, whitespace or a type", async () => {
		await record();
		await writeFile(
			file,
			'import { helper } from "./helper.ts";\n\n/** Doubles twice as clearly. */\nexport function double(value: unknown): number {\n\treturn helper(value)  *  2;\n}\n',
		);
		assert.deepEqual(await plugins.changedBase(context), []);
	});

	it("names a file whose code changed, in the marks, an apply and changedBase", async () => {
		await record();
		const observer = recording<PluginMarks>();
		const attached = await plugins.marks(observer, context);
		assert.deepEqual(attached?.value.base, []);
		await writeFile(
			file,
			'import { helper } from "./helper.ts";\nexport const double = (value: number) => helper(value) * 3;\n',
		);
		assert.deepEqual(await plugins.changedBase(context), [file]);
		assert.deepEqual(await applied(plugins), [file]);
		await eventually(
			() => observer.values.at(-1)?.base ?? [],
			(named) => named.includes(file),
		);
		attached?.detach();
	});

	it("keeps out of the marks a file whose edit changed no code", async () => {
		await plugins.scripts("server", context);
		await record();
		const observer = recording<PluginMarks>();
		const attached = await plugins.marks(observer, context);
		await writeFile(join(root, "alpha", "server.ts"), "export const alpha = 2;\n");
		await writeFile(file, `// Edited.\n${await readFile(file, "utf8")}`);
		await plugins.changedBase(context);
		await eventually(
			() => observer.values.at(-1)?.dirty ?? [],
			(dirty) => dirty.includes(ids.pluginPath("alpha")),
		);
		// Chord names it (its bytes differ); the marks leave it out (its code is the same).
		assert.deepEqual(plugins.state.value.base, [file]);
		assert.deepEqual(observer.values.at(-1)?.base, []);
		attached?.detach();
	});

	// Chord publishes no new list for a file it names already, so the marks kept the comment-only edit's comparison
	// while the apply's guard compared the code edit after it: no Restart offered, the page held.
	it("shows an apply's comparison in the marks: a code edit after a comment-only edit of a file Chord names already", async () => {
		await record();
		const observer = recording<PluginMarks>();
		const attached = await plugins.marks(observer, context);
		const source = await readFile(file, "utf8");
		await writeFile(file, `// A comment only.\n${source}`);
		assert.deepEqual(await applied(plugins), []);
		await eventually(
			() => (observer.values.at(-1) ?? attached?.value)?.base,
			(named) => named !== undefined && named.length === 0,
		);
		// The marks as they were: nothing published.
		assert.equal(observer.values.length, 0);
		// The same file's code changes now; Chord's list stays the same.
		await writeFile(file, `// A comment only.\n${source.replace("* 2", "* 3")}`);
		assert.deepEqual(await plugins.changedBaseNow(), [file]);
		await eventually(
			() => (observer.values.at(-1) ?? attached?.value)?.base,
			(named) => named?.includes(file) === true,
		);
		// The next apply's comparison finds the same: the marks are not published again.
		const published = observer.values.length;
		assert.deepEqual(await applied(plugins), [file]);
		await new Promise((resolve) => setImmediate(resolve));
		assert.equal(observer.values.length, published);
		attached?.detach();
	});

	it("shows an apply's comparison in the marks: a code edit whose code is then back, only a comment differing", async () => {
		await record();
		const observer = recording<PluginMarks>();
		const attached = await plugins.marks(observer, context);
		const source = await readFile(file, "utf8");
		await writeFile(file, source.replace("* 2", "* 3"));
		assert.deepEqual(await applied(plugins), [file]);
		await eventually(
			() => (observer.values.at(-1) ?? attached?.value)?.base,
			(named) => named?.includes(file) === true,
		);
		// The code as it was, a comment more: the bytes differ from the record's, the code doesn't.
		await writeFile(file, `// A comment only.\n${source}`);
		assert.deepEqual(await applied(plugins), []);
		await eventually(
			() => (observer.values.at(-1) ?? attached?.value)?.base,
			(named) => named !== undefined && named.length === 0,
		);
		attached?.detach();
	});

	it("names an import that turns into a type import", async () => {
		await record();
		await writeFile(file, (await readFile(file, "utf8")).replace("import {", "import type {"));
		assert.deepEqual(await plugins.changedBase(context), [file]);
	});

	it("names a removed file", async () => {
		await record();
		await rm(file);
		assert.deepEqual(await plugins.changedBase(context), [file]);
	});

	it("names a file edited before its record, whatever the edit", async () => {
		const hash = createHash("sha256")
			.update(await readFile(file))
			.digest("hex");
		await writeFile(file, `// Only a comment.\n${await readFile(file, "utf8")}`);
		const before = code.records;
		await plugins.watchBase(new Map([[file, hash]]));
		await eventually(
			() => code.records,
			(records) => records > before,
		);
		assert.deepEqual(await plugins.changedBase(context), [file]);
	});

	it("answers an apply while a record's code is still hashed, and drops the file from the marks once it is", async () => {
		// The hash of every file held until the test lets it go; `asked` once the record read the file and asks for it.
		let release = () => {};
		const held = new Promise<void>((resolve) => {
			release = resolve;
		});
		let ask = () => {};
		const asked = new Promise<void>((resolve) => {
			ask = resolve;
		});
		const hold = observed(
			selectionOf(),
			new BaseCodeChanges({
				codeOf: async (path, bytes) => {
					ask();
					await held;
					return codeOf(path, bytes);
				},
			}),
		);
		const hash = createHash("sha256")
			.update(await readFile(file))
			.digest("hex");
		await hold.watchBase(new Map([[file, hash]]));
		const observer = recording<PluginMarks>();
		const attached = await hold.marks(observer, context);
		await asked;
		await writeFile(file, `// A comment only.\n${await readFile(file, "utf8")}`);
		// Chord names the file; its code isn't hashed yet: the apply answers at once, the file in its list.
		assert.deepEqual(await applied(hold), [file]);
		release();
		await eventually(
			() => observer.values.at(-1)?.base,
			(named) => named !== undefined && named.length === 0,
		);
		attached?.detach();
		hold.close();
	});
});

describe("baselines", () => {
	it("takes a kind's first set made in a step as its baseline, also when the step's reload throws", async () => {
		await pluginFolder("work", "worker.ts");
		await plugins.scripts("server", context);
		const result = await plugins.apply(
			[
				{
					name: "workers",
					kinds: ["worker"],
					reload: async () => {
						throw Error("step threw");
					},
				},
			],
			context,
		);
		assert.equal(result.stopped?.step, "workers");
		assert.equal(plugins.current("worker")?.[0]?.plugin.name, "work");
		assert.equal(plugins.rows().applied().kinds.worker?.[0]?.plugin, "work", "the step's first set is the baseline");
	});

	it("names a first set's baseline by a judgement of the files it was built from: its take discovers first", async (t) => {
		await plugins.scripts("server", context);
		await pluginFolder("beta", "web.tsx", { name: "acme.gamma" });
		await writeFile(join(root, "beta", "web.tsx"), "export const beta = 2;\n");
		t.mock.method(
			PluginSelection.prototype,
			"judge",
			async () => {
				throw new Error("out of descriptors");
			},
			{ times: 1 },
		);
		await assert.rejects(plugins.build([], context), /out of descriptors/, "the build's discovery refused");
		await plugins.scripts("web", context);
		const web = plugins.applied.value.kinds.web?.find(({ plugin }) => plugin === "beta");
		assert.equal(web?.name, "acme.gamma", "named by the files the set was built from, never an older judgement's");
	});

	it("takes no baseline while its take's discovery is refused, and takes it at the next first take", async (t) => {
		await plugins.scripts("server", context);
		await pluginFolder("beta", "web.tsx", { name: "acme.gamma" });
		t.mock.method(
			PluginSelection.prototype,
			"judge",
			async () => {
				throw new Error("out of descriptors");
			},
			{ times: 2 },
		);
		await assert.rejects(plugins.build([], context), /out of descriptors/, "the build's discovery refused");
		await plugins.scripts("web", context);
		assert.equal(plugins.applied.has("web"), false, "no baseline under an older judgement's names");
		await plugins.scripts("web", context);
		const web = plugins.applied.value.kinds.web?.find(({ plugin }) => plugin === "beta");
		assert.equal(web?.name, "acme.gamma", "the next first take names it");
	});

	it("records no baseline after the close, also once a held first judgement settles", async () => {
		const selection = new HeldSelection(
			[{ path: root, origin: "yours", required: false, layer: undefined, installed: false }],
			NO_SOURCES_ROOT,
			"9.9.9",
		);
		const held = observed(selection);
		const starting = held.scripts("server", context);
		await eventually(
			() => selection.turns.length,
			(n) => n === 1,
		);
		held.close();
		selection.turns[0]!.release();
		await starting.catch(() => {});
		assert.equal(held.applied.has("server"), false, "nothing recorded after the close");
	});

	it("records nothing of a step that ends after the close", async () => {
		await pluginFolder("work", "worker.ts");
		await plugins.scripts("server", context);
		await plugins
			.apply(
				[
					{
						name: "workers",
						kinds: ["worker"],
						reload: async () => {
							plugins.close();
							throw Error("closed");
						},
					},
				],
				context,
			)
			.catch(() => {});
		assert.equal(plugins.applied.has("worker"), false, "nothing recorded after the close");
	});

	it("tells nothing of the page's first set after the close", async () => {
		const selection = new HeldSelection(
			[{ path: root, origin: "yours", required: false, layer: undefined, installed: false }],
			NO_SOURCES_ROOT,
			"9.9.9",
		);
		const held = observed(selection);
		await writeFile(join(root, "beta", "web.tsx"), "export const broken = ;");
		const starting = held.scripts("web", context);
		await eventually(
			() => selection.turns.length,
			(n) => n === 1,
		);
		held.close();
		selection.turns[0]!.release();
		await starting.catch(() => {});
		assert.deepEqual(failures.followed.value, [], "no failed build told after the close");
	});
});

describe("scopes", () => {
	it("refuses moved for a folder found under another Chord name (its root's link renamed) while the old name runs", async () => {
		const dir = await realpath(await mkdtemp(join(tmpdir(), "real-")));
		try {
			await writeFile(join(dir, "server.ts"), "export const x=1");
			await writeFile(
				join(dir, "plugin.json"),
				JSON.stringify({ name: "acme.x", title: "X", description: "X", version: "1.0.0" }),
			);
			await symlink(dir, join(root, "z"), "dir");
			await plugins.scripts("server", context);
			assert.ok(plugins.applied.value.kinds.server?.some((p) => p.plugin === "z" && p.name === "acme.x"));
			await rename(join(root, "z"), join(root, "a"));
			await plugins.build([], context);
			const name = ids.plugin("acme.x");
			assert.equal(plugins.rows().byName(name)?.plugin, "a");
			const scope = plugins.rows().scopeOf(name);
			assert.equal(
				scope.kind === "scope" ? [scope.winner, ...scope.claimants].map((p) => p.plugin).join(",") : scope.why,
				"moved",
				"moved while the old Chord name runs",
			);
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});
});
