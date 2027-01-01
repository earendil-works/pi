// `pi-roam plugin new`'s scaffold (`src/plugin-kit/`): the files it writes (the counter recipe renamed, and nothing
// else changed in it; the manifest and the maker naming one plugin, A's name reader judging the maker), the one input
// check the command and the agents' tool share, a target never replaced, and its staging: two scaffolds of one target,
// a file written into the claimed target, a failed write and a cancelled call each leave only what was there. The
// longest name formats and checks clean with the repository's Biome (its type check: the release test).

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	dashedNameWarning,
	type NewPluginArgs,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import { ROOT, version } from "../src/install.ts";
import { checkPluginRepository } from "../src/plugin-kit/check.ts";
import { newPluginProblems } from "../src/plugin-kit/input.ts";
import { scaffoldPlugin } from "../src/plugin-kit/scaffold.ts";
import {
	derivedTitle,
	HELLO,
	makerName,
	type PiRoamSource,
	RECIPE_FILES,
	RECIPE_FOLDER,
	repositoryFiles,
} from "../src/plugin-kit/templates.ts";
import { pluginTsName, readManifest } from "../src/plugin-manifest.ts";

/** This checkout's `apps/roam`: its recipe is the one the scaffold reads. */
const APP = fileURLToPath(new URL("..", import.meta.url));

/** The Pi Roam package the tests scaffold against. */
const ROAM: PiRoamSource = { kind: "published", root: APP, version: "1.12.0" };

/** Every file the scaffold writes, sorted. */
const FILES = [
	".gitignore",
	"CHANGELOG.md",
	"README.md",
	"biome.json",
	"contract.ts",
	"messages.ts",
	"package.json",
	"plugin.json",
	"plugin.ts",
	"server.ts",
	"test/counter-view.test.tsx",
	"test/server.test.ts",
	"tsconfig.json",
	"web.tsx",
];

/** A request for `name` into `folder`. */
function request(folder: string, name = "acme.reading-list", extra: Partial<NewPluginArgs> = {}): NewPluginArgs {
	return { folder, name, description: "Links to read later, for people and agents.", ...extra } as NewPluginArgs;
}

/** A scratch folder, removed after the test. */
async function scratch(t: { after: (fn: () => Promise<void>) => void }): Promise<string> {
	const dir = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-scaffold-")));
	t.after(() => rm(dir, { recursive: true, force: true }));
	return dir;
}

/** The recipe's texts, as the scaffold reads them. */
async function recipe(): Promise<Record<(typeof RECIPE_FILES)[number], string>> {
	const entries = await Promise.all(
		RECIPE_FILES.map(async (file) => [file, await readFile(join(APP, RECIPE_FOLDER, file), "utf8")] as const),
	);
	return Object.fromEntries(entries) as Record<(typeof RECIPE_FILES)[number], string>;
}

/** The refusal's text `run` throws. */
async function refusal(run: () => Promise<unknown>): Promise<string> {
	try {
		await run();
	} catch (error) {
		return (error as Error).message;
	}
	assert.fail("not refused");
}

describe("the files", () => {
	it("the guide's whole package.json is the scaffold's, renamed, with a repository and a dependency", async () => {
		const guide = await readFile(join(APP, "docs/writing-plugins.md"), "utf8");
		const shown = JSON.parse(/```json\n(\{\n\t"name": "@acme\/[^`]*)```/.exec(guide)?.[1] ?? "{}") as Record<
			string,
			unknown
		>;
		const written = JSON.parse(await readFile(join(APP, "examples/hello/package.json"), "utf8")) as Record<
			string,
			unknown
		>;
		const { name: _name, description: _description, ...rest } = written;
		const { name: _shown, description: _said, repository, dependencies, ...same } = shown;
		assert.deepEqual(same, rest);
		assert.deepEqual([typeof repository, typeof dependencies], ["string", "object"]);
	});

	it("are the listed ones; plugin.json and plugin.ts name one plugin, the maker A's reader judges", async () => {
		const files = repositoryFiles(
			{ name: "acme.reading-list", title: "Reading list", description: "Links." },
			ROAM,
			await recipe(),
		);
		assert.deepEqual([...files.keys()], FILES);
		const manifest = readManifest(files.get("plugin.json")!, "installed", "1.12.0");
		assert.equal(manifest.kind, "read");
		if (manifest.kind === "read") {
			assert.equal(manifest.manifest.name, "acme.reading-list");
			assert.equal(manifest.manifest.title, "Reading list");
			assert.equal(manifest.manifest.version, "0.1.0");
			assert.deepEqual(manifest.warnings, []);
		}
		assert.deepEqual(pluginTsName(files.get("plugin.ts")!), { kind: "name", name: "acme.reading-list" });
		assert.ok(!files.get("plugin.ts")!.includes("/*"), "plugin.ts holds line comments only");
		assert.match(files.get("plugin.ts")!, /export const readingListPlugin = plugin\("acme\.reading-list"\);/);
		assert.equal(files.get("README.md")!.split("\n").slice(0, 3).join("\n"), "# Reading list\n\nLinks.");
		assert.match(files.get("messages.ts")!, /de: \{/);
	});

	it("the maker, the derived title", () => {
		assert.equal(makerName("acme.reading-list"), "readingListPlugin");
		assert.equal(makerName("acme.tools.x2-y"), "x2YPlugin");
		assert.equal(makerName("hello"), "helloPlugin");
		assert.equal(derivedTitle("acme.reading-list"), "Reading list");
	});

	it("the recipe's files with two names replaced and nothing else changed", async () => {
		const texts = await recipe();
		const files = repositoryFiles({ name: "acme.reading-list", title: "R", description: "D" }, ROAM, texts);
		for (const file of RECIPE_FILES) {
			const back = files
				.get(file)!
				.replaceAll("acme.reading-list", "acme.counter")
				.replaceAll("readingListPlugin", "counterPlugin");
			assert.equal(back, texts[file], file);
		}
		// A new name holding the old ones is replaced once.
		const nested = repositoryFiles({ name: "acme.counter.rc-counter", title: "R", description: "D" }, ROAM, texts);
		assert.match(nested.get("contract.ts")!, /rcCounterPlugin\.thing\("counter"/);
		assert.match(nested.get("plugin.ts")!, /plugin\("acme\.counter\.rc-counter"\)/);
	});

	it("package.json: the manifest's description, the pi-roam-plugin keyword, MIT; peer ^version, dev dependency exact, the tool pins; a release's tarballs and overrides as they are", async () => {
		const texts = await recipe();
		const published = JSON.parse(
			repositoryFiles({ name: "acme.reading-list", title: "R", description: "D" }, ROAM, texts).get("package.json")!,
		);
		assert.equal(published.name, "acme-reading-list");
		assert.equal(published.description, "D");
		assert.deepEqual(published.keywords, ["pi-roam-plugin"]);
		assert.equal(published.license, "MIT");
		assert.equal(published.repository, undefined);
		assert.equal(published.type, "module");
		assert.deepEqual(published.peerDependencies, { "@earendil-works/pi-roam": "^1.12.0" });
		assert.equal(published.devDependencies["@earendil-works/pi-roam"], "1.12.0");
		assert.equal(published.overrides, undefined);
		assert.equal(published.scripts.prepublishOnly, "npm run check && npm test && pi-roam plugin check --published .");
		const release: PiRoamSource = {
			kind: "release",
			root: APP,
			version: "1.12.0",
			spec: "file:/r/earendil-works-pi-roam-1.12.0.tgz",
			overrides: { "@earendil-works/chord": "file:/r/earendil-works-chord-1.12.0.tgz" },
		};
		const released = JSON.parse(
			repositoryFiles({ name: "acme.reading-list", title: "R", description: "D" }, release, texts).get(
				"package.json",
			)!,
		);
		assert.equal(released.devDependencies["@earendil-works/pi-roam"], "file:/r/earendil-works-pi-roam-1.12.0.tgz");
		assert.deepEqual(released.peerDependencies, { "@earendil-works/pi-roam": "^1.12.0" });
		assert.deepEqual(released.overrides, release.overrides);
	});
});

describe("the input", () => {
	const problems = (extra: Partial<NewPluginArgs>) => newPluginProblems(request("/tmp/x/new", "acme.polls", extra));

	it("refuses a reserved, a malformed and a too long name; takes 128 characters", () => {
		assert.match(
			problems({ name: "pi.polls" as NewPluginArgs["name"] }).join(),
			/reserved for Pi Roam's shipped plugins/,
		);
		assert.match(
			problems({ name: "earendil.x" as NewPluginArgs["name"] }).join(),
			/reserved for Pi Roam's shipped plugins/,
		);
		assert.match(problems({ name: "Acme.Polls" as NewPluginArgs["name"] }).join(), /kebab-case/);
		const longest = `acme.${"a".repeat(123)}`;
		assert.deepEqual(problems({ name: longest as NewPluginArgs["name"] }), []);
		assert.match(problems({ name: `${longest}b` as NewPluginArgs["name"] }).join(), /longer than 128/);
	});

	it("refuses an empty, a two-line or a too long title or description, and a derived title past 200", () => {
		assert.match(problems({ title: "  " }).join(), /title: empty/);
		assert.match(problems({ title: "a\nb" }).join(), /title: one line/);
		assert.match(problems({ title: "a".repeat(201) }).join(), /title: longer than 200/);
		assert.match(problems({ description: " \t" }).join(), /description: empty/);
		assert.match(problems({ description: "a\r\nb" }).join(), /description: one line/);
		assert.match(problems({ description: "a".repeat(601) }).join(), /description: longer than 600/);
		assert.deepEqual(problems({ title: "a".repeat(200), description: "a".repeat(600) }), []);
		// Counted as the schema and the manifest count: code points (Astra's final review, must 7).
		assert.deepEqual(problems({ title: `${"A".repeat(199)}𐐀` }), []);
		assert.match(problems({ title: " Polls" }).join(), /title: no space at its start or end/);
		assert.match(problems({ description: "Polls. " }).join(), /description: no space at its start or end/);
		// The README's summary: a paragraph, never a heading; `#general` is no heading.
		assert.match(problems({ description: "# Polls" }).join(), /not a Markdown heading/);
		assert.deepEqual(problems({ description: "#general polls for the team." }), []);
	});

	it("refuses a folder that names no new folder, as typed, before any resolve", () => {
		// A last name with space at an edge: a plugin source's text is read trimmed (Astra's final review, must 3).
		for (const folder of [
			"code/x",
			"~",
			"~/",
			"/",
			"/tmp/x/",
			"/tmp/x/.",
			"/tmp/x/..",
			"new/.",
			"~/new/..",
			"~/new ",
			"~/ new",
		])
			assert.match(newPluginProblems(request(folder)).join(), /folder/, folder);
		for (const folder of ["/tmp/x/new", "~/code/new", "/tmp/../tmp/new"])
			assert.deepEqual(newPluginProblems(request(folder)), [], folder);
	});

	it("warns of a dashed part's tool spelling", () => {
		assert.equal(
			dashedNameWarning("acme.reading-list"),
			"reading-list reads reading_list in a kind's tool names: acme__reading_list__counter__increment",
		);
		assert.equal(dashedNameWarning("acme.polls"), undefined);
	});
});

describe("writing", () => {
	it("writes the repository into a new folder and answers its real path; ~/ reads in the home given", async (t) => {
		const dir = await scratch(t);
		await mkdir(join(dir, "home", "code"), { recursive: true });
		const made = await scaffoldPlugin(request("~/code/reading-list"), join(dir, "home"), ROAM, [], context);
		assert.deepEqual(made, { folder: join(dir, "home", "code", "reading-list"), files: FILES });
		assert.deepEqual((await readdir(join(dir, "home", "code"))).sort(), ["reading-list"], "no staging folder left");
		assert.match(await readFile(join(made.folder, "plugin.ts"), "utf8"), /plugin\("acme\.reading-list"\)/);
	});

	it("refuses an existing target, a file, an empty folder, a full one, a link, and leaves each as it was", async (t) => {
		const dir = await scratch(t);
		await writeFile(join(dir, "file"), "kept");
		await mkdir(join(dir, "empty"));
		await mkdir(join(dir, "full"));
		await writeFile(join(dir, "full", "sentinel"), "kept");
		await symlink(join(dir, "nowhere"), join(dir, "link"));
		for (const name of ["file", "empty", "full", "link"])
			assert.match(
				await refusal(() => scaffoldPlugin(request(join(dir, name)), dir, ROAM, [], context)),
				/already exists/,
			);
		assert.equal(await readFile(join(dir, "file"), "utf8"), "kept");
		assert.deepEqual(await readdir(join(dir, "empty")), []);
		assert.deepEqual(await readdir(join(dir, "full")), ["sentinel"]);
		assert.deepEqual((await readdir(dir)).sort(), ["empty", "file", "full", "link"]);
	});

	it("refuses a target holding a plugin root not made yet (~/.config/pi below a home with no Pi), writing nothing", async (t) => {
		const dir = await scratch(t);
		await mkdir(join(dir, ".config"));
		const roots = [join(dir, ".config", "pi", "plugins")];
		assert.match(
			await refusal(() => scaffoldPlugin(request(join(dir, ".config", "pi")), dir, ROAM, roots, context)),
			/holds the plugin root/,
		);
		assert.deepEqual(await readdir(join(dir, ".config")), []);
	});

	it("refuses a target inside a plugin root, the root itself or below it, before writing anything", async (t) => {
		const dir = await scratch(t);
		await mkdir(join(dir, "plugins", "inner"), { recursive: true });
		const roots = [join(dir, "plugins")];
		for (const target of [
			join(dir, "plugins"),
			join(dir, "plugins", "polls"),
			join(dir, "plugins", "inner", "polls"),
		])
			assert.match(
				await refusal(() => scaffoldPlugin(request(target), dir, ROAM, roots, context)),
				/is in or holds the plugin root .*: new makes a plugin as a source in a folder of its own/,
				target,
			);
		assert.deepEqual((await readdir(join(dir, "plugins"))).sort(), ["inner"]);
		assert.deepEqual(await readdir(join(dir, "plugins", "inner")), []);
	});

	it("refuses a parent that is missing or no folder", async (t) => {
		const dir = await scratch(t);
		await writeFile(join(dir, "file"), "");
		assert.match(
			await refusal(() => scaffoldPlugin(request(join(dir, "gone", "x")), dir, ROAM, [], context)),
			/does not exist/,
		);
		assert.match(
			await refusal(() => scaffoldPlugin(request(join(dir, "file", "x")), dir, ROAM, [], context)),
			/no folder/,
		);
	});

	it("two scaffolds of one target at once: one made, one refused, no staging folder left", async (t) => {
		const dir = await scratch(t);
		const results = await Promise.allSettled([
			scaffoldPlugin(request(join(dir, "polls")), dir, ROAM, [], context),
			scaffoldPlugin(request(join(dir, "polls")), dir, ROAM, [], context),
		]);
		assert.deepEqual(results.map((result) => result.status).sort(), ["fulfilled", "rejected"]);
		assert.deepEqual(await readdir(dir), ["polls"]);
		assert.deepEqual(
			(await readdir(join(dir, "polls"))).sort(),
			[...new Set(FILES.map((file) => file.split("/")[0]!))].sort(),
		);
	});

	it("a parent it can't write to and a call cancelled after staging leave nothing: no staging folder, no target", async (t) => {
		const dir = await scratch(t);
		await mkdir(join(dir, "locked"));
		await chmod(join(dir, "locked"), 0o500);
		try {
			assert.match(
				await refusal(() => scaffoldPlugin(request(join(dir, "locked", "polls")), dir, ROAM, [], context)),
				/EACCES/,
			);
		} finally {
			await chmod(join(dir, "locked"), 0o700);
		}
		assert.deepEqual(await readdir(join(dir, "locked")), []);
		const cancelled = withCancel(context);
		cancelled.cancel(new Error("stopped"));
		await refusal(() => scaffoldPlugin(request(join(dir, "polls")), dir, ROAM, [], cancelled.context));
		assert.deepEqual((await readdir(dir)).sort(), ["locked"]);
	});

	// Astra's final review, must 6: a Stop seen only once the rename published the repository is no failure.
	it("a stop after the rename committed still answers the made folder", async (t) => {
		const dir = await scratch(t);
		const folder = join(dir, "project");
		const stop = withCancel(context);
		const late = Object.create(context, {
			abortSignal: {
				get() {
					if (existsSync(join(folder, "plugin.json"))) stop.cancel(new Error("stopped"));
					return stop.context.abortSignal;
				},
			},
		});
		const made = await scaffoldPlugin(request(folder), dir, ROAM, [], late);
		assert.equal(made.folder, folder);
	});
});

/** Runs the checkout's `tool` with `args` in `cwd` under a hard timeout. */
function run(tool: string, args: readonly string[], cwd: string): Promise<{ code: number; output: string }> {
	return new Promise((done) => {
		execFile(
			join(APP, "..", "..", "node_modules", ".bin", tool),
			args,
			{ cwd, timeout: 120_000 },
			(error, out, err) =>
				done({ code: error === null ? 0 : typeof error.code === "number" ? error.code : -1, output: out + err }),
		);
	});
}

describe("the longest name", () => {
	it("formats, then checks clean; the formatted maker still names the plugin, and a changed one is caught", async (t) => {
		const dir = await scratch(t);
		const name = `acme.${"a".repeat(60)}-${"b".repeat(62)}`;
		assert.equal(name.length, 128);
		const made = await scaffoldPlugin(request(join(dir, "long"), name), dir, ROAM, [], context);
		// The repository's Biome base, as an install has it.
		await mkdir(join(made.folder, "node_modules", "@earendil-works"), { recursive: true });
		await symlink(APP, join(made.folder, "node_modules", "@earendil-works", "pi-roam"));
		const formatted = await run("biome", ["check", "--write", "."], made.folder);
		assert.equal(formatted.code, 0, formatted.output);
		const checked = await run("biome", ["check", "--error-on-warnings", "."], made.folder);
		assert.equal(checked.code, 0, checked.output);
		const maker = await readFile(join(made.folder, "plugin.ts"), "utf8");
		assert.deepEqual(pluginTsName(maker), { kind: "name", name });
		assert.deepEqual(pluginTsName(maker.replace(name, "acme.other")), { kind: "name", name: "acme.other" });
		// `pi-roam plugin check` of the formatted repository: no finding but the dashed name's; a literal changed
		// after the format, the mismatch.
		const findings = await checkPluginRepository(made.folder, ROAM.version, context);
		assert.deepEqual(
			findings.map(({ level, path }) => `${level} ${path}`),
			["warning plugin.json"],
		);
		await writeFile(join(made.folder, "plugin.ts"), maker.replace(name, "acme.other"));
		const changed = await checkPluginRepository(made.folder, ROAM.version, context);
		assert.ok(
			changed.some(
				({ level, path, text }) => level === "error" && path === "plugin.ts" && /names another plugin/.test(text),
			),
			JSON.stringify(changed),
		);
	});
});

describe("the example", () => {
	// Astra's final review, must 4: only the checked-in example is ever replaced.
	it("examples:write --out writes into a new folder and refuses one that holds anything, deleting nothing", async (t) => {
		const dir = await scratch(t);
		const script = join(APP, "scripts", "write-examples.ts");
		const write = (out: string) =>
			new Promise<number>((done) =>
				execFile(
					process.execPath,
					["--conditions=source", "--disable-warning=ExperimentalWarning", script, "--out", out],
					{ timeout: 60_000, env: { ...process.env, NODE_TEST_CONTEXT: undefined } },
					(error) => done(error === null ? 0 : typeof error.code === "number" ? error.code : -1),
				),
			);
		assert.equal(await write(join(dir, "fresh")), 0);
		assert.ok((await readdir(join(dir, "fresh"))).includes("plugin.json"));
		await mkdir(join(dir, "kept"));
		await writeFile(join(dir, "kept", "unrelated"), "keep");
		assert.notEqual(await write(join(dir, "kept")), 0);
		assert.deepEqual(await readdir(join(dir, "kept")), ["unrelated"]);
	});

	it("examples/hello is the scaffold's output for acme.hello, byte for byte", async (t) => {
		const dir = await scratch(t);
		const roam = { kind: "published", root: ROOT, version: version() } as const;
		const made = await scaffoldPlugin({ ...HELLO, folder: join(dir, "hello") }, dir, roam, [], context);
		const example = join(APP, "examples", "hello");
		const stale =
			"examples/hello is not the scaffold's output: run npm run examples:write (in apps/roam) and commit it";
		for (const file of made.files)
			assert.equal(
				await readFile(join(example, file), "utf8").catch(() => undefined),
				await readFile(join(made.folder, file), "utf8"),
				`${file}: ${stale}`,
			);
		const listed = async (folder: string): Promise<string[]> =>
			(await readdir(folder, { recursive: true, withFileTypes: true }))
				.filter((entry) => entry.isFile())
				.map((entry) => join(entry.parentPath, entry.name).slice(folder.length + 1))
				.sort();
		assert.deepEqual(await listed(example), await listed(made.folder), stale);
	});
});
