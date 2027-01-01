// The docs object on the server (`server.ts`, `docs-found.ts`): a session's worker lists the base's shipped docs in
// their reading order, each with its title, summary and size, then every chosen plugin by name with its manifest's
// title and description and its Plugins page state (a plugin edited and not applied: changed), its README (the
// manifest's words) and its `docs/` topics; `prefix` narrows the plugins. A person and the server are refused. Paths
// and folders on This device, and where Pi Roam's code is (`root`), go only to a session whose agents hold Work there,
// asked at each call (This device hidden in the session: none). A topic that can't be read is a row saying why (a
// link out of the folder, a FIFO, not UTF-8, a folder), and the rest is listed; a 2 MB topic is listed by its head, a
// character cut at the head's end dropped; repeated lists keep no descriptor open. A README added or removed shows at
// the next call, no apply. Of one name in both owner roots, the Pi's own copy is listed and read. A plugin switched off
// is listed off, its docs still read; switched on again, loaded; one failing only on a session's worker, failed. The
// pending states (off but not removed yet, on but not delivered yet) are `plugin-states.ts`'s own
// (`plugins/control/test/plugin-states.test.ts`): a list passes it the same five values the Plugins page reads, and a
// real server holds neither state on demand. A read or an outline of one plugin's topic locates only that plugin's
// folder, walks no rows and reads none of the Plugins page's state. A list stops on Stop between plugins. A near id is
// suggested only for a doc that is there. A section-only doc is refused whole and read by section; a topic is read only
// while its plugin's `docs/` lists it; an unknown id is refused naming a near one; an outline answers the headings.
//
// One server for the file: each case reads its own plugin's docs or the shipped ones; the one that edits a plugin edits
// only its own (`edited`), whose state no other case reads.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import files, { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { promisify } from "node:util";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	isChordError,
	type PiRoamPrincipal,
	until,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing, PI_ROAM_CODE, ServerRuntime, SHIPPED_DOCS } from "@earendil-works/pi-roam/v1/server";
import {
	ids,
	person,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { SUMMARY_CHARS } from "../doc-text.ts";
import { listDocs } from "../docs-found.ts";
import { type DocId, type DocRow, Docs, type DocsList, type PluginDocs } from "../own.ts";

const run = promisify(execFile);

/** Where the test's plugins are written, and the file their link points to (outside both). */
let root: string;

/** The test plugins' folders. */
let probe: string;
let edited: string;
/** The Pi's own copy of `test.docs-twin` (a copy of that name is in the shared root too). */
let own: string;

/** A copy of `test.docs-twin`: its README and its topic `which` say which copy it is. */
const TWIN = (which: string) => ({ "README.md": `# Twin\n\n${which}\n`, "docs/which.md": `# Which\n\n${which}\n` });

let t: TestServer;
let h: TestHarness;

/** Plugin folder `dir`, named `test.<name>`, with `files` (path: text or bytes). */
async function writePlugin(dir: string, name: string, files: Record<string, string | Uint8Array>): Promise<string> {
	const all = {
		"plugin.json": JSON.stringify({
			name: `test.${name}`,
			version: "1.0.0",
			title: `Docs ${name}`,
			description: `The ${name} plugin of the docs tests.`,
		}),
		"plugin.ts": `import { plugin } from "@earendil-works/pi-roam/v1";\n\n/** The maker. */\nexport const p = plugin("test.${name}");\n`,
		"server.ts": 'import { defineFacet } from "@earendil-works/pi-roam/v1";\nexport default defineFacet(() => {});\n',
		...files,
	};
	for (const [path, text] of Object.entries(all)) {
		await mkdir(join(dir, path, ".."), { recursive: true });
		await writeFile(join(dir, path), text);
	}
	return dir;
}

/** A paragraph whose `é` (two bytes in UTF-8) straddles byte 8,192 of its file, after `start`. */
function straddling(start: string): string {
	const before = 8191 - Buffer.byteLength(start);
	return `${start}${"x".repeat(before)}é and more\n`;
}

before(async () => {
	root = await mkdtemp(join(tmpdir(), "pi-roam-docs-"));
	await writeFile(join(root, "secret.md"), "# Secret\n\nOutside every plugin.\n");
	probe = await writePlugin(join(root, "docs-probe"), "docs-probe", {
		"README.md": "# Probe\n\nThe README's own words.\n",
		"docs/guide.md": "# Guide\n\nHow to use the probe.\n\n## Setup\n\nSteps.\n",
		"docs/binary.md": new Uint8Array([0x23, 0x20, 0xff, 0xfe, 0x0a]),
		"docs/big.md": `# Big\n\nA large doc.\n\n${"A line of the big doc.\n".repeat(100_000)}`,
		"docs/straddle.md": straddling("# Straddle\n\nIts summary.\n\n"),
	});
	await symlink(join(root, "secret.md"), join(probe, "docs", "outside.md"));
	await mkdir(join(probe, "docs", "folder.md"));
	if (process.platform !== "win32") await run("mkfifo", [join(probe, "docs", "fifo.md")]);
	edited = await writePlugin(join(root, "docs-edited"), "docs-edited", {});
	// One name in both owner roots: the Pi's own copy (in the data directory's `plugins/`) and the shared one.
	const dataDir = await mkdtemp(join(tmpdir(), "pi-roam-docs-data-"));
	own = await writePlugin(join(dataDir, "plugins", "docs-twin"), "docs-twin", TWIN("The Pi's own copy."));
	// A plugin of the Pi's own root, which a switch may turn off (the tested root's are required).
	await writePlugin(join(dataDir, "plugins", "docs-switched"), "docs-switched", {
		"README.md": "# Switched\n\nOn or off.\n",
	});
	const sharedRoot = join(root, "shared");
	await writePlugin(join(sharedRoot, "docs-twin-shared"), "docs-twin", TWIN("The shared copy."));
	t = await testServer({ plugins: [TEST_MODEL_PROVIDER, probe, edited], dataDir, sharedRoot }, context);
	// A real session, whose agents hold Work on This device while it is shown there.
	h = await testHarness(t, { plugins: [] }, context);
});

after(async () => {
	try {
		await h?.close(context);
	} finally {
		try {
			await t?.close(context);
		} finally {
			if (root !== undefined) await rm(root, { recursive: true, force: true });
		}
	}
});

/** The session's worker, as the agents' tools call. */
const worker = (): PiRoamPrincipal => ({ kind: "worker", session: h.session });

/** Runs `call` as the session's worker. */
function asWorker<T>(call: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return t.host.root(call, context, { principal: worker() });
}

/** `Docs.list` as the session's worker. */
const list = (prefix?: string) =>
	asWorker(async (ctx) => (await ctx.get(Docs, {})).list(prefix === undefined ? {} : { prefix }, ctx));

/** `Docs.read` as the session's worker. */
const read = (args: { doc: string; section?: string; part?: number }) =>
	asWorker(async (ctx) => (await ctx.get(Docs, {})).read({ ...args, doc: args.doc as DocId }, ctx));

/** `Docs.outline` as the session's worker. */
const outline = (doc: string) => asWorker(async (ctx) => (await ctx.get(Docs, {})).outline({ doc: doc as DocId }, ctx));

/** Shows or hides This device in the session: hidden, the session's agents hold no Work on it. */
async function showDevice(shown: boolean): Promise<void> {
	const store = await thingsStore(t.host, context);
	const device = await t.host.root(
		async (ctx) => (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value,
		context,
	);
	await store.setSwitch({ workspace: h.workspace, item: { kind: "thing", thing: device }, shown }, context);
}

/** A doc of Pi Roam's `docs/`. */
const file = (name: string) => readFile(new URL(`../../../docs/${name}.md`, import.meta.url), "utf8");

/** Every listed doc's path and every listed plugin's folder: none without Work. */
const paths = (list: DocsList) => [
	...[...list.base, ...list.plugins.flatMap(({ docs }) => docs)].flatMap((row) =>
		row.kind === "doc" && row.path !== undefined ? [row.path] : [],
	),
	...list.plugins.flatMap(({ folder }) => (folder === undefined ? [] : [folder])),
];

/** Plugin `name` in a listing. */
function pluginOf(list: DocsList, name: string): PluginDocs {
	const found = list.plugins.find(({ plugin }) => plugin === name);
	assert.ok(found !== undefined, `${name} is listed`);
	return found;
}

/** Doc `doc` of a plugin's listing. */
function docOf(plugin: PluginDocs, doc: string): DocRow | undefined {
	return plugin.docs.find((row) => row.doc === doc);
}

/** The built-ins' manifests as their files say. */
function builtIns(): {
	readonly name: string;
	readonly title: string;
	readonly description: string;
	readonly default?: "on" | "off";
}[] {
	const plugins = new URL("../../", import.meta.url);
	return readdirSync(plugins, { withFileTypes: true })
		.map((entry) => new URL(`${entry.name}/plugin.json`, plugins))
		.filter((manifest) => existsSync(manifest))
		.map((manifest) => JSON.parse(readFileSync(manifest, "utf8")));
}

/** The descriptors this process holds open. */
const openDescriptors = () => readdirSync(process.platform === "linux" ? "/proc/self/fd" : "/dev/fd").length;

describe("pi.docs.docs", () => {
	it("lists the shipped docs in reading order with title, summary and size", async () => {
		const listed = await list();
		assert.deepEqual(
			listed.base.map(({ doc }) => doc),
			SHIPPED_DOCS.map(({ topic }) => `pi:${topic}`),
		);
		const overview = listed.base[0]!;
		assert.ok(overview.kind === "doc");
		assert.equal(overview.title, "Pi Roam");
		assert.match(overview.summary, /^What Pi and Pi Roam are/);
		assert.equal(overview.tokens, Math.ceil(Buffer.byteLength(await file("pi-roam")) / 3.5));
		assert.ok(overview.whole);
		const reference = listed.base.find(({ doc }) => doc === "pi:target-api")!;
		assert.ok(reference.kind === "doc" && !reference.whole);
	});

	it("lists the changelog saying when to read it, and reads it whole and by a version", async () => {
		const row = (await list()).base.find(({ doc }) => doc === "pi:changelog")!;
		assert.ok(row.kind === "doc" && row.whole);
		assert.equal(row.title, "Pi Roam's changelog");
		assert.match(row.summary, /Read it when you update a plugin to a newer Pi Roam/);
		assert.ok(row.summary.length <= SUMMARY_CHARS, `${row.summary.length} characters`);
		assert.ok(row.path?.endsWith("/CHANGELOG.md"));
		const doc = "pi:changelog";
		const whole = await read({ doc });
		assert.equal(whole.title, row.title);
		const version = (await outline(doc)).headings.find(({ level }) => level === 2)!;
		const section = await read({ doc, section: version.title });
		assert.equal(section.section, version.key);
		assert.ok(section.text.startsWith(`## ${version.title}`) && whole.text.includes(section.text));
	});

	it("lists every built-in by name with its manifest's title and description, its state and its README", async () => {
		const listed = await list();
		const names = listed.plugins.map(({ plugin }) => plugin);
		assert.deepEqual(names, [...names].sort(), "by name");
		for (const manifest of builtIns()) {
			const listedPlugin = pluginOf(listed, manifest.name);
			assert.equal(listedPlugin.title, manifest.title, manifest.name);
			assert.equal(listedPlugin.description, manifest.description, manifest.name);
			// Session Info ships off (its manifest's `default`); every other built-in is loaded.
			assert.equal(listedPlugin.state.kind, manifest.default === "off" ? "off" : "loaded", manifest.name);
			const readme = docOf(listedPlugin, manifest.name);
			assert.ok(readme?.kind === "doc", `${manifest.name}'s README`);
			assert.deepEqual([readme.title, readme.summary], [manifest.title, manifest.description]);
		}
	});

	it("lists a plugin's topics by name, each that can't be read saying why, the rest listed", async () => {
		const probed = pluginOf(await list(), "test.docs-probe");
		const rows = Object.fromEntries(probed.docs.map((row) => [row.doc, row]));
		const why = (topic: string) => {
			const row = rows[`test.docs-probe:${topic}`];
			return row?.kind === "unreadable" ? row.why : row?.kind;
		};
		assert.deepEqual(
			{ title: probed.title, readme: rows["test.docs-probe"]?.kind === "doc" && rows["test.docs-probe"].summary },
			{ title: "Docs docs-probe", readme: "The docs-probe plugin of the docs tests." },
			"the README's row has the manifest's words",
		);
		const guide = rows["test.docs-probe:guide"];
		assert.ok(guide?.kind === "doc" && guide.title === "Guide" && guide.summary === "How to use the probe.");
		const big = rows["test.docs-probe:big"];
		assert.ok(big?.kind === "doc" && big.title === "Big" && big.summary === "A large doc." && big.tokens > 600_000);
		const straddle = rows["test.docs-probe:straddle"];
		assert.ok(straddle?.kind === "doc" && straddle.summary === "Its summary.", JSON.stringify(straddle));
		assert.equal(why("binary"), "not UTF-8 text");
		assert.equal(why("outside"), "outside its folder");
		assert.equal(why("folder"), "not a file");
		if (process.platform !== "win32") assert.equal(why("fifo"), "not a file");
	});

	it("keeps no descriptor open across lists", async () => {
		await list();
		const open = openDescriptors();
		for (let round = 0; round < 10; round++) await list();
		// Each list opens one per README and topic (about 50): a leak would add hundreds.
		assert.ok(openDescriptors() - open < 10, `${open} open before, ${openDescriptors()} after`);
	});

	it("narrows the plugins to a prefix, the base's docs still listed", async () => {
		const listed = await list("test.docs-");
		assert.deepEqual(
			listed.plugins.map(({ plugin }) => plugin),
			["test.docs-edited", "test.docs-probe", "test.docs-switched", "test.docs-twin"],
		);
		assert.equal(listed.base.length, SHIPPED_DOCS.length);
	});

	it("shows a README added or removed at the next call, and a plugin edited and not applied as changed", async () => {
		assert.equal(docOf(pluginOf(await list(), "test.docs-edited"), "test.docs-edited"), undefined);
		await writeFile(join(edited, "README.md"), "# Edited\n\nNow with a README.\n");
		assert.equal(docOf(pluginOf(await list(), "test.docs-edited"), "test.docs-edited")?.kind, "doc");
		assert.equal((await read({ doc: "test.docs-edited" })).text, "# Edited\n\nNow with a README.\n");
		await rm(join(edited, "README.md"));
		assert.equal(docOf(pluginOf(await list(), "test.docs-edited"), "test.docs-edited"), undefined);
		await writeFile(
			join(edited, "server.ts"),
			'import { defineFacet } from "@earendil-works/pi-roam/v1";\nexport default defineFacet(() => { /* edited */ });\n',
		);
		await until(t.plugins, (marks) => marks.dirty.some((plugin) => plugin.endsWith("docs-edited")), context);
		assert.equal(pluginOf(await list(), "test.docs-edited").state.kind, "changed");
	});

	it("reads a plugin's README and topics, a topic only while its docs/ lists it", async () => {
		const readme = await read({ doc: "test.docs-probe" });
		assert.deepEqual([readme.title, readme.text], ["Docs docs-probe", "# Probe\n\nThe README's own words.\n"]);
		const guide = await read({ doc: "test.docs-probe:guide", section: "Setup" });
		assert.deepEqual([guide.title, guide.section, guide.text], ["Guide", "h2", "## Setup\n\nSteps.\n"]);
		assert.deepEqual(
			(await outline("test.docs-probe:guide")).headings.map(({ key, title }) => [key, title]),
			[
				["h1", "Guide"],
				["h2", "Setup"],
			],
		);
		await assert.rejects(
			read({ doc: "test.docs-probe:big" }),
			(error) => isChordError(error, "unavailable") && /too large/.test(error.message),
		);
		await writeFile(join(probe, "docs", "gone.md"), "# Gone\n");
		assert.equal(docOf(pluginOf(await list(), "test.docs-probe"), "test.docs-probe:gone")?.kind, "doc");
		await rm(join(probe, "docs", "gone.md"));
		await assert.rejects(read({ doc: "test.docs-probe:gone" }), (error) => isChordError(error, "invalid"));
	});

	it("lists and reads the Pi's own copy of a name both owner roots hold", async () => {
		const rows = (await t.host.registry(ServerRuntime, context)).value.plugins.rows().all;
		assert.deepEqual(
			rows
				.filter(({ manifest }) => manifest?.name === "test.docs-twin")
				.map(({ dir, verdict }) => [dir, verdict.kind]),
			[
				[own, "chosen"],
				[join(root, "shared", "docs-twin-shared"), "shadowed"],
			],
			"the shared copy is there, shadowed",
		);
		const twins = (await list()).plugins.filter(({ plugin }) => plugin === "test.docs-twin");
		assert.equal(twins.length, 1, "one plugin of the name");
		assert.equal(twins[0]!.folder, own);
		const which = docOf(twins[0]!, "test.docs-twin:which");
		assert.ok(which?.kind === "doc" && which.summary === "The Pi's own copy.", JSON.stringify(which));
		assert.equal((await read({ doc: "test.docs-twin" })).text, "# Twin\n\nThe Pi's own copy.\n");
		assert.equal((await read({ doc: "test.docs-twin:which" })).text, "# Which\n\nThe Pi's own copy.\n");
	});

	it("lists a plugin switched off as off, its docs still listed and read, and loaded again once on", async () => {
		const runtime = await t.host.registry(ServerRuntime, context);
		const turn = async (on: boolean) => {
			const request = { plugins: ["test.docs-switched"], on };
			const answer = await runtime.value.plugins.change({ kind: "switch", request }, context);
			assert.equal(answer.kind, "delivered", JSON.stringify(answer));
		};
		await turn(false);
		try {
			const off = pluginOf(await list(), "test.docs-switched");
			assert.equal(off.state.kind, "off");
			assert.equal(docOf(off, "test.docs-switched")?.kind, "doc");
			assert.equal((await read({ doc: "test.docs-switched" })).text, "# Switched\n\nOn or off.\n");
		} finally {
			await turn(true);
		}
		assert.equal(pluginOf(await list(), "test.docs-switched").state.kind, "loaded");
	});

	it("reads one plugin's topic by its name alone: no other plugin's folder, no rows walked, no Plugins page state", async (test) => {
		const plugins = (await t.host.registry(ServerRuntime, context)).value.plugins;
		const state = (["marks", "failures", "applied", "owed", "projection"] as const).map((name) => ({
			name,
			calls: test.mock.method(plugins, name).mock,
		}));
		const located: string[] = [];
		let walked = 0;
		const rows = plugins.rows;
		test.mock.method(plugins, "rows", () => {
			const real = rows();
			return {
				...real,
				get all() {
					walked++;
					return real.all;
				},
				location: (plugin: Parameters<typeof real.location>[0], root?: string) => {
					located.push(plugin);
					return real.location(plugin, root);
				},
			};
		});
		assert.equal((await read({ doc: "test.docs-probe:guide" })).title, "Guide");
		assert.equal((await outline("test.docs-probe:guide")).headings.length, 2);
		const probeRow = rows().byName(ids.plugin("test.docs-probe"))!;
		assert.deepEqual(new Set(located), new Set([probeRow.plugin]), "only the read plugin's folder");
		assert.equal(walked, 0, "no walk of the rows");
		assert.deepEqual(
			state.filter(({ calls }) => calls.callCount() > 0).map(({ name }) => name),
			[],
			"none of the Plugins page's state",
		);
	});

	it("lists a plugin failing only on a session's worker as failed", async () => {
		const runtime = (await t.host.registry(ServerRuntime, context)).value;
		const plugin = runtime.plugins.rows().byName(ids.plugin("test.docs-probe"))!.plugin;
		const session = ids.session("docs-failing");
		runtime.workerReported(session, {
			kind: "ready",
			incarnation: 1,
			report: { failed: [{ plugin, error: new Error("fails on a worker only") }] },
		});
		try {
			assert.equal(pluginOf(await list(), "test.docs-probe").state.kind, "failed");
		} finally {
			runtime.workerReported(session, { kind: "exited", incarnation: 1 });
		}
		assert.notEqual(pluginOf(await list(), "test.docs-probe").state.kind, "failed");
	});

	it("stops a list on Stop between plugins, also past plugins that open no file", async () => {
		const rows = (await t.host.registry(ServerRuntime, context)).value.plugins.rows();
		const stop = withCancel(context);
		const visited: string[] = [];
		const found = {
			rows: {
				...rows,
				location: (plugin: Parameters<typeof rows.location>[0], root?: string) => {
					visited.push(plugin);
					stop.cancel();
					return rows.location(plugin, root);
				},
			},
			stateOf: () => ({ kind: "loaded" }) as const,
		};
		await assert.rejects(listDocs(found, "test.docs-", false, stop.context));
		assert.equal(visited.length, 1, visited.join(", "));
	});

	it("reads a doc with its path under Work from one open of its file", async (test) => {
		const guide = join(probe, "docs", "guide.md");
		const open = test.mock.method(files, "open");
		syncBuiltinESMExports();
		try {
			const answer = await read({ doc: "test.docs-probe:guide" });
			assert.equal(answer.path, guide);
			assert.equal(open.mock.calls.filter(({ arguments: [path] }) => path === guide).length, 1, "one open");
		} finally {
			open.mock.restore();
			syncBuiltinESMExports();
		}
	});

	it("refuses a person and the server", async () => {
		const leo = await person(t, { name: "Leo" }, context);
		for (const principal of [leo, { kind: "server" } as const])
			await assert.rejects(
				t.host.root((ctx) => ctx.get(Docs, {}), context, { principal }),
				(error) => isChordError(error, "forbidden"),
				principal.kind,
			);
	});

	it("shows paths and Pi Roam's code only while the session's agents hold Work on This device, asked at each call", async () => {
		const withWork = await list();
		assert.ok(paths(withWork)[0]!.endsWith("docs/pi-roam.md"));
		assert.deepEqual(withWork.root, PI_ROAM_CODE);
		const probed = pluginOf(withWork, "test.docs-probe");
		assert.equal(probed.folder, probe);
		const guide = docOf(probed, "test.docs-probe:guide");
		assert.ok(guide?.kind === "doc" && guide.path === join(probe, "docs", "guide.md"));
		const whole = await read({ doc: "pi:pi-roam" });
		assert.ok(whole.path?.endsWith("docs/pi-roam.md"));
		await showDevice(false);
		try {
			const without = await list();
			assert.deepEqual([paths(without), without.root], [[], undefined]);
			assert.equal((await read({ doc: "pi:pi-roam" })).path, undefined);
		} finally {
			await showDevice(true);
		}
	});

	it("reads a doc whole, a section-only doc by section only, and a part", async () => {
		const whole = await read({ doc: "pi:pi-roam" });
		const text = await file("pi-roam");
		assert.deepEqual(
			{ ...whole, path: undefined },
			{
				kind: "text",
				doc: "pi:pi-roam",
				title: "Pi Roam",
				chars: text.length,
				part: 0,
				parts: 1,
				text,
				path: undefined,
			},
		);
		await assert.rejects(
			read({ doc: "pi:target-api" }),
			(error) => isChordError(error, "invalid") && /pi:target-api is read by section/.test(error.message),
		);
		const section = await read({ doc: "pi:target-api", section: "h2" });
		assert.equal(section.section, "h2");
		assert.ok(section.text.startsWith("#") && section.chars === section.text.length);
		const recipes = await file("recipes");
		const part = await read({ doc: "pi:recipes", part: 2 });
		assert.equal(part.chars, recipes.length);
		assert.ok(part.parts > 1 && part.part === 2 && recipes.includes(part.text));
	});

	it("refuses an unknown id, naming a near one", async () => {
		for (const [doc, near] of [
			["pi.recipes", ' (did you mean "pi:recipes"?)'],
			["pi:docs", ' (did you mean "pi.docs"?)'],
			["test.docs-probe.guide", ' (did you mean "test.docs-probe:guide"?)'],
			["test:docs-probe", ' (did you mean "test.docs-probe"?)'],
			["test:docs-edited", ""],
			["test.docs-probe:Guide", ""],
			["pi:process", ""],
			["../docs/process", ""],
		] as const)
			await assert.rejects(
				read({ doc }),
				(error) =>
					isChordError(error, "invalid") &&
					error.message === `docs: no doc "${doc}"${near}: pi__docs__tools__list lists the docs`,
				doc,
			);
	});

	it("answers an outline's page: the headings with their keys and sizes", async () => {
		const page = await outline("pi:names");
		assert.equal(page.page, 1);
		assert.equal(page.headings[0]!.key, "h1");
		assert.equal(
			page.headings.reduce((sum, { own }) => sum + own, 0),
			(await file("names")).length,
		);
	});
});
