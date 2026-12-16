// The one plugins component the base calls (`src/observed-plugins.ts`), over Chord's real one and plugin folders of the
// test's own: after a call that discovered, the new discovery is judged (its manifests read) and reaches its followers
// as rows, an unchanged one publishes nothing, a manifest-only edit publishes; judgements run in order, a later one wins
// and a failed one keeps the last rows (an initial failure fails `judged`); a kind's first set is its baseline of what
// runs, also from a step whose reload throws; a judgement superseded while it read publishes nothing; nothing is
// recorded after the close; a folder found under a renamed link is moved while its old Chord name runs; the page's first
// web set tells its failed builds once; the marks are followed through a watch; a base file
// counts as changed only when its code did (a comment or a type alone is no change), and the marks show an apply's
// comparison though Chord's list did not change (a code edit after a comment-only one, and back), the same marks not
// published again; a scoped apply is judged as an apply.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, realpath, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { type Context, BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import { createPlugins, type Discovery, type RolloutStep } from "@earendil-works/chord/plugins";
import type { PluginMarks } from "@earendil-works/p4/v1";
import type { DiscoveryRows } from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import { BaseCodeChanges, codeOf } from "../src/base-code-changes.ts";
import { ObservedPlugins } from "../src/observed-plugins.ts";
import { PluginFailures } from "../src/plugin-failures.ts";
import { PluginSelection, type SelectionSnapshot } from "../src/plugin-selection.ts";
import { recording } from "./observer.ts";
import { eventually } from "./until.ts";

/** The origin of a plugin of the sources' root: none is configured here. */
const NO_SOURCES_ROOT = (): never => assert.fail("no root here gives its plugins' origins one by one");

let root: string;
let failures: PluginFailures;
let plugins: ObservedPlugins;
/** The code comparison `plugins` hashes base records with. */
let code: BaseCodeChanges;
/** What the judgements' failures said. */
let judgeFailures: unknown[];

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

/** The observed component over a fresh Chord component of the root, judging with `selection`. */
function observed(selection: PluginSelection, codeChanges = new BaseCodeChanges()): ObservedPlugins {
	return new ObservedPlugins(
		createPlugins(
			{
				roots: [{ path: root, required: false }],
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
		selection,
		(error) => judgeFailures.push(error),
		codeChanges,
	);
}

/** The root's selection: its plugins someone's own. */
function selectionOf(): PluginSelection {
	return new PluginSelection(
		[{ path: root, origin: "yours", required: false, layer: undefined }],
		NO_SOURCES_ROOT,
		"9.9.9",
	);
}

beforeEach(async () => {
	root = await realpath(await mkdtemp(join(tmpdir(), "p4-observed-")));
	await pluginFolder("alpha", "server.ts");
	await pluginFolder("beta", "web.tsx");
	// Keep the fixture writes before the watcher starts, including on sub-millisecond file systems.
	await new Promise((resolve) => setTimeout(resolve, 20));
	failures = new PluginFailures();
	code = new BaseCodeChanges();
	judgeFailures = [];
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
		await plugins.judged(context);
		assert.equal(observer.values.length, 0);
		await pluginFolder("gamma", "server.ts");
		await plugins.build([], context);
		await plugins.judged(context);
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
				await plugins.judged(context);
				return observer.values.at(-1);
			},
			(rows) => rows !== undefined && shown(rows)[0]![1] === "Alpha",
		);
	});

	it("judges a scoped apply as an apply: its discovery's rows published, only the plugin it took shipped", async () => {
		await plugins.scripts("server", context);
		const observer = recording<DiscoveryRows>();
		await plugins.discoveryRows.attach(observer, context);
		await pluginFolder("gamma", "server.ts");
		await pluginFolder("delta", "server.ts");
		const shipped: string[][] = [];
		// What the rows said as the step ran: a scoped apply's discovery is judged before any host reloads.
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
		await plugins.judged(context);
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
	it("fails `judged` when the first judgement failed, and keeps the last rows when a later one fails", async () => {
		const selection = new HeldSelection(
			[{ path: root, origin: "yours", required: false, layer: undefined }],
			NO_SOURCES_ROOT,
			"9.9.9",
		);
		const held = observed(selection);
		try {
			const first = held.scripts("server", context);
			await eventually(
				() => selection.turns.length,
				(turns) => turns === 1,
			);
			selection.turns[0]!.release(new Error("out of descriptors"));
			await assert.rejects(first, /out of descriptors/);
			await assert.rejects(held.judged(context), /out of descriptors/);
			assert.equal(judgeFailures.length, 1);
			await pluginFolder("gamma", "server.ts");
			const second = held.build([], context);
			await eventually(
				() => selection.turns.length,
				(turns) => turns === 2,
			);
			selection.turns[1]!.release();
			await second;
			await held.judged(context);
			assert.deepEqual(
				shown(held.discoveryRows.value).map(([plugin]) => plugin),
				["alpha", "beta", "gamma"],
			);
			await writeFile(join(root, "gamma", "server.ts"), "export const gamma = 2;\n");
			await pluginFolder("delta", "server.ts");
			const third = held.build([], context);
			await eventually(
				() => selection.turns.length,
				(turns) => turns === 3,
			);
			selection.turns[2]!.release(new Error("later failure"));
			await third;
			await held.judged(context);
			assert.deepEqual(
				shown(held.discoveryRows.value).map(([plugin]) => plugin),
				["alpha", "beta", "gamma"],
				"a failed judgement keeps the last rows",
			);
			assert.equal(judgeFailures.length, 2);
		} finally {
			held.close();
		}
	});

	it("takes nothing after the close: a judgement still held then publishes no rows and reports nothing", async () => {
		const selection = new HeldSelection(
			[{ path: root, origin: "yours", required: false, layer: undefined }],
			NO_SOURCES_ROOT,
			"9.9.9",
		);
		const held = observed(selection);
		const first = held.build([], context);
		await eventually(
			() => selection.turns.length,
			(turns) => turns === 1,
		);
		await first;
		held.close();
		selection.turns[0]!.release();
		await held.judged(context);
		assert.deepEqual(held.discoveryRows.value.plugins, []);
		assert.equal(judgeFailures.length, 0);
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
		base = await realpath(await mkdtemp(join(tmpdir(), "p4-observed-base-")));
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
	assert.equal(plugins.rows().applied().kinds.worker?.[0]?.plugin, "work");
});

it("publishes no judgement whose discovery was replaced while it read, also when the later one fails", async () => {
	const selection = new HeldSelection(
		[{ path: root, origin: "yours", required: false, layer: undefined }],
		NO_SOURCES_ROOT,
		"9.9.9",
	);
	const held = observed(selection);
	try {
		await held.build([], context);
		await eventually(
			() => selection.turns.length,
			(n) => n === 1,
		);
		selection.turns[0]!.release();
		await held.judged(context);
		await pluginFolder("gamma", "server.ts");
		await held.build([], context);
		await eventually(
			() => selection.turns.length,
			(n) => n === 2,
		);
		await rm(join(root, "gamma"), { recursive: true });
		await held.build([], context);
		assert.equal(
			held.discovery.plugins.some((p) => p.name === "gamma"),
			false,
		);
		selection.turns[1]!.release();
		await eventually(
			() => selection.turns.length,
			(n) => n === 3,
		);
		const stale = held.rows().all.some((p) => p.plugin === "gamma");
		selection.turns[2]!.release(new Error("later read failed"));
		await held.judged(context);
		assert.deepEqual(
			[stale, held.rows().all.some((p) => p.plugin === "gamma")],
			[false, false],
			"no superseded judgement's rows",
		);
	} finally {
		held.close();
	}
});

it("records no baseline after the close, also once a held first judgement settles", async () => {
	const selection = new HeldSelection(
		[{ path: root, origin: "yours", required: false, layer: undefined }],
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
		await plugins.judged(context);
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
