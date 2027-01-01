// Staging a plugin source (`src/plugin-sources/staging.ts`): the inert preview. npm through a stand-in npm (a Node
// script answering `view` from a table and `pack` with fixture tarballs, logging every command), git through `file://`
// bare repositories; nothing reaches the network. Resolution (npm's newest fitting version; git's refs exactly), the
// owned copy (`.pi-roam-copy` first, `copy.json` last), the walk's refusals, the reads (manifests, makers, packages, peers),
// folder sources in place, and that nothing of a package runs and no dependency is installed.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createWriteStream } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { after, describe, it } from "node:test";
import { createGzip } from "node:zlib";
import { BACKGROUND_CONTEXT, type PluginName, type PluginSourceKey, withCancel } from "@earendil-works/pi-roam/v1";
import { KINDS } from "../../src/app.ts";
import { noGit } from "../../src/plugin-sources/git-tool.ts";
import { symlinkName } from "../../src/plugin-sources/source.ts";
import { type Staged, type StageResult, type StagingContext, stage } from "../../src/plugin-sources/staging.ts";

const ROAM = "1.12.0";

/** How long a fixture's git or tar may take: a local repository or a small archive answers at once. */
const FIXTURE_MS = 30_000;

/** Folders made by this file, removed after. */
const made: string[] = [];
after(async () => {
	for (const dir of made) await rm(dir, { recursive: true, force: true });
});

/** A new temporary folder (its real path). */
async function temp(): Promise<string> {
	const dir = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-staging-")));
	made.push(dir);
	return dir;
}

/** Writes `files` under `dir`. */
async function write(dir: string, files: Readonly<Record<string, string>>): Promise<void> {
	for (const [path, text] of Object.entries(files)) {
		await mkdir(dirname(join(dir, path)), { recursive: true });
		await writeFile(join(dir, path), text);
	}
}

/** A one-plugin repository's files: `package.json` (with `pkg`'s fields), `plugin.json`, the maker and a facet. */
function pluginFiles(
	name = "acme.polls",
	pkg: Readonly<Record<string, unknown>> = { name: "@acme/polls", version: "1.2.0" },
	manifest: Readonly<Record<string, unknown>> = {},
): Record<string, string> {
	return {
		"package.json": JSON.stringify({ peerDependencies: { "@earendil-works/pi-roam": "^1.12.0" }, ...pkg }),
		"plugin.json": JSON.stringify({ name, version: "1.2.0", title: "Polls", description: "Polls.", ...manifest }),
		"plugin.ts": `import { plugin } from "@earendil-works/pi-roam/v1";\nexport const pollsPlugin = plugin("${name}");\n`,
		"server.ts": "export default {};\n",
	};
}

/** A gzipped tarball of `files` under `package/`, as npm packs one. */
async function tarball(files: Readonly<Record<string, string>>): Promise<string> {
	const dir = await temp();
	await write(join(dir, "package"), files);
	execFileSync("tar", ["-czf", "out.tgz", "package"], { cwd: dir, timeout: FIXTURE_MS });
	return join(dir, "out.tgz");
}

/** A stand-in npm: `view <asked>` prints `views[asked]`, `pack -- <spec>` copies `packs[spec]`; every call logged. */
async function standInNpm(
	views: Readonly<Record<string, unknown>>,
	packs: Readonly<Record<string, string>>,
): Promise<{ readonly command: readonly string[]; readonly log: string }> {
	const dir = await temp();
	const log = join(dir, "log.jsonl");
	await write(dir, {
		"tables.json": JSON.stringify({ views, packs }),
		"npm.mjs": [
			'import { appendFileSync, copyFileSync, readFileSync } from "node:fs";',
			'import { join } from "node:path";',
			"const args = process.argv.slice(2);",
			`appendFileSync(${JSON.stringify(log)}, JSON.stringify({ args, cwd: process.cwd() }) + "\\n");`,
			`const { views, packs } = JSON.parse(readFileSync(${JSON.stringify(join(dir, "tables.json"))}, "utf8"));`,
			"const spec = args[args.indexOf('--') + 1];",
			"if (args[0] === 'view') {",
			"  if (!(spec in views)) { console.error('E404'); process.exit(1); }",
			"  console.log(JSON.stringify(views[spec]));",
			"} else if (args[0] === 'pack') {",
			"  if (!(spec in packs)) { console.error('E404'); process.exit(1); }",
			"  copyFileSync(packs[spec], join(args[args.indexOf('--pack-destination') + 1], 'package.tgz'));",
			"} else process.exit(3);",
		].join("\n"),
	});
	await writeFile(log, "");
	return { command: [process.execPath, join(dir, "npm.mjs")], log };
}

/** The commands the stand-in npm ran, by their first argument. */
async function npmRan(log: string): Promise<string[]> {
	const lines = (await readFile(log, "utf8")).split("\n").filter((line) => line !== "");
	return lines.map((line) => (JSON.parse(line) as { args: string[] }).args[0] ?? "");
}

/** A staging context over a fresh copies folder; `overrides` change any part. */
async function context(overrides: Partial<StagingContext> = {}): Promise<StagingContext> {
	const lines: string[] = [];
	return {
		version: ROAM,
		kinds: Object.keys(KINDS),
		hostPackages: new Set(["react", "react-dom"]),
		copies: await temp(),
		npm: undefined,
		roots: [],
		pluginDirs: [],
		home: "/home/nobody",
		admits: () => true,
		against: { generation: 3, revision: 0 },
		stateOf: (name: PluginName) => (name === "pi.files" ? "off" : "missing"),
		log: (line: string) => lines.push(line),
		tools: new Set(),
		copyMade: () => {},
		copyGone: () => {},
		...overrides,
	};
}

/** `result` as a staged source, failing the test otherwise. */
function staged(result: StageResult): Staged {
	assert.equal(result.kind, "staged", result.kind === "staged" ? "" : result.why);
	return result as Staged;
}

/** Why `result` was refused, failing the test otherwise. */
function refusal(result: StageResult): string {
	assert.equal(result.kind, "refused", JSON.stringify(result));
	return result.kind === "refused" ? result.why : "";
}

/**
 * A git repository holding `files` on branch `main` (`push` publishes it), served as `https://git.test/acme/<name>`: git's own `insteadOf`
 * (through `GIT_CONFIG_*` in this process's environment, which the commands inherit) maps that to a local bare
 * repository, so nothing reaches the network.
 */
async function gitRepository(name: string, files: Readonly<Record<string, string>>) {
	const work = await temp();
	const git = (...args: string[]) =>
		execFileSync("git", ["-c", "user.email=t@example.com", "-c", "user.name=t", ...args], {
			cwd: work,
			encoding: "utf8",
			timeout: FIXTURE_MS,
		}).trim();
	git("init", "--quiet", "--initial-branch=main");
	await write(work, files);
	git("add", "--all");
	git("commit", "--quiet", "--message", "one");
	const served = await temp();
	execFileSync("git", ["clone", "--quiet", "--bare", work, join(served, name)], { timeout: FIXTURE_MS });
	// As GitHub does: a commit that is no branch's tip may be fetched by itself (a recorded artifact).
	execFileSync("git", ["config", "uploadpack.allowReachableSHA1InWant", "true"], {
		cwd: join(served, name),
		timeout: FIXTURE_MS,
	});
	const index = Number(process.env.GIT_CONFIG_COUNT ?? "0");
	process.env[`GIT_CONFIG_KEY_${index}`] = `url.file://${join(served, name)}.insteadOf`;
	process.env[`GIT_CONFIG_VALUE_${index}`] = `https://git.test/acme/${name}`;
	process.env.GIT_CONFIG_COUNT = String(index + 1);
	const push = () => git("push", "--quiet", "--force", "--tags", join(served, name), "refs/heads/main");
	return { source: `git:git.test/acme/${name}`, git, push, head: () => git("rev-parse", "HEAD") };
}

describe("stage: npm", () => {
	it("follows the tag latest: the newest version npm answers, packed, walked and read; nothing installed or run", async () => {
		const npm = await standInNpm(
			{ "@acme/polls@latest": { name: "@acme/polls", version: "1.2.0" } },
			{
				"@acme/polls@1.2.0": await tarball({
					...pluginFiles("acme.polls", undefined, { requires: ["pi.files"] }),
					"node_modules/left-pad/index.js": "",
					"node_modules/left-pad/package.json": "{}",
				}),
			},
		);
		const pi = await context({ npm: npm.command });
		const result = staged(await stage("npm:@acme/polls", undefined, pi, BACKGROUND_CONTEXT));
		const link = symlinkName("npm:@acme/polls" as PluginSourceKey);
		assert.deepEqual(result.artifact, { kind: "npm", name: "@acme/polls", version: "1.2.0" });
		assert.equal(result.link, link);
		assert.deepEqual(
			result.plugins.map(({ path, chordName, facets, manifest }) => ({
				path,
				chordName,
				facets,
				name: manifest.name,
			})),
			[{ path: "", chordName: link, facets: ["server"], name: "acme.polls" }],
		);
		assert.deepEqual(result.offered, ["pi.files"]);
		assert.deepEqual(result.peers, [{ package: "@acme/polls", range: "^1.12.0" }]);
		assert.deepEqual(result.against, { generation: 3, revision: 0 });
		assert.deepEqual(await npmRan(npm.log), ["view", "pack"]);
		const copy = join(pi.copies, result.copy ?? "");
		assert.deepEqual((await readdir(copy)).sort(), [".pi-roam-copy", "copy.json", "package"]);
		assert.deepEqual(JSON.parse(await readFile(join(copy, "copy.json"), "utf8")), {
			source: "npm:@acme/polls",
			request: "npm:@acme/polls",
			artifact: result.artifact,
			deps: "none",
			provisional: false,
			loadFailed: false,
		});
	});

	it("takes the newest version of a range whose @earendil-works/pi-roam peer range fits; refuses when none fits", async () => {
		const views = {
			"@acme/polls@^1.2": [
				{ name: "@acme/polls", version: "1.2.0", peerDependencies: { "@earendil-works/pi-roam": "^1.12.0" } },
				{ name: "@acme/polls", version: "1.3.0", peerDependencies: { "@earendil-works/pi-roam": "^1.12.0" } },
				{ name: "@acme/polls", version: "1.4.0", peerDependencies: { "@earendil-works/pi-roam": "^1.13.0" } },
			],
			"@acme/polls@2.x": [
				{ name: "@acme/polls", version: "2.0.0", peerDependencies: { "@earendil-works/pi-roam": "^2.0.0" } },
			],
		};
		const npm = await standInNpm(views, {
			"@acme/polls@1.3.0": await tarball(pluginFiles("acme.polls", { name: "@acme/polls", version: "1.3.0" })),
		});
		const pi = await context({ npm: npm.command });
		assert.equal(staged(await stage("npm:@acme/polls@^1.2", undefined, pi, BACKGROUND_CONTEXT)).artifact.kind, "npm");
		assert.match(
			refusal(await stage("npm:@acme/polls@2.x", undefined, pi, BACKGROUND_CONTEXT)),
			/needs Pi Roam \^2\.0\.0/,
		);
	});

	it("fetches a recorded artifact exactly, without asking npm which version", async () => {
		const npm = await standInNpm({}, { "@acme/polls@1.2.0": await tarball(pluginFiles()) });
		const pi = await context({ npm: npm.command });
		const target = { kind: "npm", name: "@acme/polls", version: "1.2.0" } as const;
		staged(await stage("npm:@acme/polls@^1", target, pi, BACKGROUND_CONTEXT));
		assert.deepEqual(await npmRan(npm.log), ["pack"]);
	});

	it("refuses what the walk and the reads refuse, leaving no copy", async () => {
		const cases: readonly [string, Record<string, string>, RegExp][] = [
			[
				"a version other than the one asked",
				pluginFiles("acme.polls", { name: "@acme/polls", version: "9.9.9" }),
				/gave @acme\/polls@9\.9\.9/,
			],
			[
				"@earendil-works/pi-roam in its dependencies",
				pluginFiles("acme.polls", {
					name: "@acme/polls",
					version: "1.2.0",
					dependencies: { "@earendil-works/pi-roam": "1.12.0" },
				}),
				/lists @earendil-works\/pi-roam in its dependencies/,
			],
			[
				"a host package in its optional dependencies",
				pluginFiles("acme.polls", { name: "@acme/polls", version: "1.2.0", optionalDependencies: { react: "19" } }),
				/lists react/,
			],
			[
				"a peer range that doesn't fit",
				pluginFiles("acme.polls", {
					name: "@acme/polls",
					version: "1.2.0",
					peerDependencies: { "@earendil-works/pi-roam": "^2" },
				}),
				/needs Pi Roam \^2/,
			],
			[
				"a peer range that can't be read",
				pluginFiles("acme.polls", {
					name: "@acme/polls",
					version: "1.2.0",
					peerDependencies: { "@earendil-works/pi-roam": "nope" },
				}),
				/can't be read/,
			],
			["an .npmrc at its install top", { ...pluginFiles(), ".npmrc": "registry=http://x" }, /\.npmrc/],
			["a reserved name", pluginFiles("pi.polls"), /reserved for Pi Roam's shipped plugins/],
			[
				"a maker naming another plugin",
				{ ...pluginFiles(), "plugin.ts": 'export const p = plugin("acme.other");' },
				/plugin\.ts declares acme\.other/,
			],
			[
				"no plugin.json",
				{ "package.json": pluginFiles()["package.json"] ?? "", "server.ts": "" },
				/plugin\.json is missing/,
			],
			["no plugin", { "package.json": pluginFiles()["package.json"] ?? "", "readme.md": "" }, /no plugin/],
		];
		for (const [what, files, expected] of cases) {
			const npm = await standInNpm({}, { "@acme/polls@1.2.0": await tarball(files) });
			const pi = await context({ npm: npm.command });
			assert.match(refusal(await stage("npm:@acme/polls@1.2.0", undefined, pi, BACKGROUND_CONTEXT)), expected, what);
			assert.deepEqual(await readdir(pi.copies), [], what);
		}
	});

	it("warns of a package with no @earendil-works/pi-roam peer range", async () => {
		const files = { ...pluginFiles(), "package.json": JSON.stringify({ name: "@acme/polls", version: "1.2.0" }) };
		const npm = await standInNpm({}, { "@acme/polls@1.2.0": await tarball(files) });
		const result = staged(
			await stage("npm:@acme/polls@1.2.0", undefined, await context({ npm: npm.command }), BACKGROUND_CONTEXT),
		);
		assert.deepEqual(result.warnings, ["@acme/polls declares no @earendil-works/pi-roam peer range"]);
	});

	it("refuses a tree holding a link, before anything reads it", async () => {
		const dir = await temp();
		await write(join(dir, "package"), pluginFiles());
		await symlink("/etc/passwd", join(dir, "package", "secrets"));
		execFileSync("tar", ["-czf", "out.tgz", "package"], { cwd: dir, timeout: FIXTURE_MS });
		const npm = await standInNpm({}, { "@acme/polls@1.2.0": join(dir, "out.tgz") });
		const pi = await context({ npm: npm.command });
		assert.match(
			refusal(await stage("npm:@acme/polls@1.2.0", undefined, pi, BACKGROUND_CONTEXT)),
			/secrets is a link or a special file/,
		);
		assert.deepEqual(await readdir(pi.copies), []);
	});

	it("refuses a package that unpacks past the bound before extracting it", async () => {
		// Chord's `FetchRefused` tells the refusal apart from a failed command. 257 MiB of zeros, gzipped as a stream (a
		// quarter MiB on disk): the bound is the archive's bytes decompressed.
		const dir = await temp();
		const chunk = Buffer.alloc(1024 * 1024);
		await pipeline(
			Readable.from(
				(function* () {
					for (let mib = 0; mib < 257; mib++) yield chunk;
				})(),
			),
			createGzip(),
			createWriteStream(join(dir, "huge.tgz")),
		);
		const npm = await standInNpm({}, { "@acme/polls@1.2.0": join(dir, "huge.tgz") });
		const pi = await context({ npm: npm.command });
		assert.match(
			refusal(await stage("npm:@acme/polls@1.2.0", undefined, pi, BACKGROUND_CONTEXT)),
			/more than 256 MiB/,
		);
		assert.deepEqual(await readdir(pi.copies), []);
	});

	it("fails on npm failing, telling it in Pi Roam's words and logging npm's output", async () => {
		const npm = await standInNpm({}, {});
		const lines: string[] = [];
		const pi = await context({ npm: npm.command, log: (line) => lines.push(line) });
		const result = await stage("npm:@acme/polls", undefined, pi, BACKGROUND_CONTEXT);
		assert.deepEqual(result, { kind: "failed", why: "npm:@acme/polls: npm view @acme/polls@latest failed (exit 1)" });
		assert.match(lines.join("\n"), /E404/);
	});

	it("refuses a source the device policy doesn't admit, and npm sources where Pi Roam has no npm", async () => {
		assert.match(
			refusal(await stage("npm:polls", undefined, await context({ admits: () => false }), BACKGROUND_CONTEXT)),
			/not allowed by device policy/,
		);
		assert.match(
			refusal(await stage("npm:polls", undefined, await context(), BACKGROUND_CONTEXT)),
			/npm isn't available/,
		);
	});
});

describe("stage: git", () => {
	it("resolves a branch, a tag (annotated: its commit), HEAD and a commit exactly", async () => {
		const repository = await gitRepository("suite", pluginFiles());
		repository.git("tag", "-a", "v1", "-m", "v1");
		repository.git("tag", "light");
		repository.push();
		const commit = repository.head();
		const pi = await context();
		for (const [ref, expected] of [
			["@main", { kind: "branch", name: "main" }],
			["@heads/main", { kind: "branch", name: "main" }],
			["@v1", { kind: "tag", name: "v1" }],
			["@tags/light", { kind: "tag", name: "light" }],
			["", { kind: "head" }],
			[`@${commit}`, { kind: "commit" }],
		] as const) {
			const result = staged(await stage(`${repository.source}${ref}`, undefined, pi, BACKGROUND_CONTEXT));
			assert.deepEqual(
				result.artifact,
				{ kind: "git", url: "https://git.test/acme/suite", ref: expected, commit },
				ref,
			);
			const copy = join(pi.copies, result.copy ?? "", "package");
			assert.deepEqual((await readdir(copy)).sort(), ["package.json", "plugin.json", "plugin.ts", "server.ts"], ref);
		}
	});

	it("refuses a name that is a branch and a tag, a name that is neither, and a short commit", async () => {
		const repository = await gitRepository("both", pluginFiles());
		repository.git("tag", "main");
		repository.push();
		const pi = await context();
		assert.match(
			refusal(await stage(`${repository.source}@main`, undefined, pi, BACKGROUND_CONTEXT)),
			/both a branch and a tag: write heads\/main or tags\/main/,
		);
		assert.match(
			refusal(await stage(`${repository.source}@nope`, undefined, pi, BACKGROUND_CONTEXT)),
			/no branch or tag nope$/,
		);
		assert.match(
			refusal(
				await stage(`${repository.source}@${repository.head().slice(0, 7)}`, undefined, pi, BACKGROUND_CONTEXT),
			),
			/give the full commit/,
		);
		assert.deepEqual(await readdir(pi.copies), []);
	});

	it("fetches a recorded commit exactly, also after the branch moved on", async () => {
		const repository = await gitRepository("pinned", pluginFiles());
		repository.push();
		const first = repository.head();
		await write(join(repository.git("rev-parse", "--show-toplevel")), { "README.md": "two" });
		repository.git("add", "--all");
		repository.git("commit", "--quiet", "--message", "two");
		repository.push();
		const target = {
			kind: "git",
			url: "https://git.test/acme/pinned",
			ref: { kind: "branch", name: "main" },
			commit: first,
		} as const;
		const result = staged(await stage(`${repository.source}@main`, target, await context(), BACKGROUND_CONTEXT));
		assert.deepEqual(result.artifact, target);
	});
});

describe("stage: a folder", () => {
	it("reads a repository in place: no copy, its real path the key", async () => {
		const dir = await temp();
		await write(
			join(dir, "my-plugin"),
			pluginFiles("ana.mine", { name: "mine", version: "0.1.0" }, { version: "0.1.0" }),
		);
		await symlink(join(dir, "my-plugin"), join(dir, "linked"));
		const pi = await context();
		const result = staged(await stage(`dir:${join(dir, "linked")}`, undefined, pi, BACKGROUND_CONTEXT));
		assert.deepEqual(
			[result.source, result.request, result.label],
			[`dir:${join(dir, "my-plugin")}`, `dir:${join(dir, "my-plugin")}`, join(dir, "my-plugin")],
		);
		assert.equal(result.copy, undefined);
		assert.deepEqual(result.artifact, { kind: "dir", path: join(dir, "my-plugin") });
		assert.deepEqual(await readdir(pi.copies), []);
	});

	it("refuses a folder of repositories, one in or around a plugin root or plugin, and a missing one", async () => {
		const dir = await temp();
		await write(join(dir, "several", "a"), pluginFiles("ana.a"));
		await write(join(dir, "root", "b"), pluginFiles("ana.b"));
		const pi = await context({ roots: [join(dir, "root")], pluginDirs: [join(dir, "root", "b")] });
		assert.match(
			refusal(await stage(`dir:${join(dir, "several")}`, undefined, pi, BACKGROUND_CONTEXT)),
			/several repositories/,
		);
		assert.match(
			refusal(await stage(`dir:${join(dir, "root", "b")}`, undefined, pi, BACKGROUND_CONTEXT)),
			/is in a plugin folder/,
		);
		assert.match(refusal(await stage(`dir:${join(dir, "gone")}`, undefined, pi, BACKGROUND_CONTEXT)), /isn't there/);
	});

	it("shows no control character of a manifest's text or a warning in its preview", async () => {
		const dir = await temp();
		const manifest = { title: "Mine\u0007", description: "One\u001b[1m two", version: "1\u0007" };
		// No @earendil-works/pi-roam peer range: a warning naming the package.
		await write(dir, {
			...pluginFiles("ana.mine", undefined, manifest),
			"package.json": JSON.stringify({ name: "name\u0007" }),
		});
		const result = staged(await stage(`dir:${dir}`, undefined, await context(), BACKGROUND_CONTEXT));
		const shown = result.plugins[0]?.manifest;
		assert.deepEqual([shown?.title, shown?.description, shown?.version], ["Mine", "One[1m two", "1"]);
		assert.ok(result.warnings.length > 0 && result.warnings.every((warning) => !warning.includes("\u0007")));
	});

	it("says how to get git where there is none, and finds it at the next try once it is installed", async (t) => {
		const repository = await gitRepository("late", pluginFiles());
		const pi = await context();
		const { PATH } = process.env;
		t.after(() => {
			process.env.PATH = PATH;
		});
		process.env.PATH = await temp();
		const why = refusal(await stage(repository.source, undefined, pi, BACKGROUND_CONTEXT));
		assert.equal(why, `${repository.source}: ${noGit(process.platform)}`);
		process.env.PATH = PATH;
		staged(await stage(repository.source, undefined, pi, BACKGROUND_CONTEXT));
	});

	it("keeps no tool check the caller stopped: the next staging checks again", async () => {
		const pi = await context();
		const caller = withCancel(BACKGROUND_CONTEXT);
		caller.cancel(new Error("stopped"));
		await assert.rejects(stage("git:git.test/acme/none", undefined, pi, caller.context), /stopped/);
		assert.equal(pi.tools.has("git"), false);
	});

	it("refuses a workspace whose install top names a host package, though no plugin's package does", async () => {
		const dir = await temp();
		await write(dir, {
			"package.json": JSON.stringify({
				name: "suite",
				workspaces: ["packages/*"],
				chord: { plugins: ["packages/*"] },
				dependencies: { react: "19" },
			}),
		});
		await write(join(dir, "packages", "mine"), pluginFiles("ana.mine", { name: "mine", version: "1.2.0" }));
		assert.match(
			refusal(await stage(`dir:${dir}`, undefined, await context(), BACKGROUND_CONTEXT)),
			/suite lists react in its dependencies/,
		);
	});
});
