// The one plugins component the base calls (`src/observed-plugins.ts`), over Chord's real one and single-file plugins
// of the test's own: after a call that discovered, a changed discovery reaches its followers as rows, an unchanged one
// publishes nothing; the page's first web set tells its failed builds once; the marks are followed through a watch;
// a base file counts as changed only when its code did (a comment or a type alone is no change), and the marks show
// an apply's comparison though Chord's list did not change (a code edit after a comment-only one, and back), the same
// marks not published again.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import { createPlugins } from "@earendil-works/chord/plugins";
import type { PluginMarks } from "@earendil-works/p4/v1";
import type { DiscoveryRows } from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import { BaseCodeChanges, codeOf } from "../src/base-code-changes.ts";
import { ObservedPlugins } from "../src/observed-plugins.ts";
import { PluginFailures } from "../src/plugin-failures.ts";
import { recording } from "./observer.ts";
import { eventually } from "./until.ts";

let root: string;
let failures: PluginFailures;
let plugins: ObservedPlugins;
/** The code comparison `plugins` hashes base records with. */
let code: BaseCodeChanges;

beforeEach(async () => {
	root = await realpath(await mkdtemp(join(tmpdir(), "p4-observed-")));
	await writeFile(join(root, "alpha.server.ts"), "export const alpha = 1;\n");
	await writeFile(join(root, "beta.web.tsx"), "export const beta = 1;\n");
	// Keep the fixture writes before the watcher starts, including on sub-millisecond file systems.
	await new Promise((resolve) => setTimeout(resolve, 20));
	failures = new PluginFailures();
	code = new BaseCodeChanges();
	plugins = new ObservedPlugins(
		createPlugins(
			{
				roots: [{ path: root, required: false }],
				kinds: {
					server: { platform: "node", hostPackages: [] },
					web: { platform: "browser", hostPackages: [] },
				},
				onError: () => {},
			},
			context,
		),
		failures,
		code,
	);
});

afterEach(async () => {
	plugins.close();
	await rm(root, { recursive: true, force: true });
});

describe("the observed plugins component", () => {
	it("publishes the first discovery's rows, a web-only plugin included, after the first use", async () => {
		const observer = recording<DiscoveryRows>();
		const attached = await plugins.discoveryRows.attach(observer, context);
		assert.deepEqual(attached?.value, { plugins: [], problems: [] });
		await plugins.scripts("server", context);
		assert.deepEqual(observer.values, [
			{
				plugins: [
					{ plugin: "alpha", root, facets: ["server"] },
					{ plugin: "beta", root, facets: ["web"] },
				],
				problems: [],
			},
		]);
	});

	it("publishes a plugin added since at the next build, and nothing for a build that found the same plugins", async () => {
		await plugins.scripts("server", context);
		const observer = recording<DiscoveryRows>();
		await plugins.discoveryRows.attach(observer, context);
		await plugins.build([], context);
		assert.equal(observer.values.length, 0);
		await writeFile(join(root, "gamma.server.ts"), "export const gamma = 1;\n");
		await plugins.build([], context);
		assert.deepEqual(
			observer.values.map(({ plugins: rows }) => rows.map(({ plugin }) => plugin)),
			[["alpha", "beta", "gamma"]],
		);
	});

	it("tells the page's first web set's failed builds once, with the build's errors", async () => {
		await writeFile(join(root, "broken.web.tsx"), "export const broken = ;\n");
		await plugins.scripts("web", context);
		const shown = failures.followed.value.map(({ host, failed }) => ({
			host,
			plugins: failed.map(({ plugin }) => plugin),
		}));
		assert.deepEqual(shown, [{ host: { kind: "web" }, plugins: ["broken"] }]);
		assert.match(failures.followed.value[0]?.failed[0]?.lines[0] ?? "", /^broken\.web\.tsx:1:\d+: /);
		const before = failures.followed.value;
		await plugins.scripts("web", context);
		assert.equal(failures.followed.value, before);
	});

	it("follows the marks through a watch: a saved plugin file turns dirty", async () => {
		await plugins.scripts("server", context);
		const observer = recording<PluginMarks>();
		const attached = await plugins.marks(observer, context);
		assert.deepEqual(attached?.value.dirty, []);
		await writeFile(join(root, "alpha.server.ts"), "export const alpha = 2;\n");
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
		await writeFile(join(root, "alpha.server.ts"), "export const alpha = 2;\n");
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
		const hold = new ObservedPlugins(
			createPlugins(
				{
					roots: [{ path: root, required: false }],
					kinds: { server: { platform: "node", hostPackages: [] } },
					onError: () => {},
				},
				context,
			),
			new PluginFailures(),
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
