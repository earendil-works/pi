// Tests of installing (slice 7c §5, slice 12 §2, §5; decision "A plugin is a folder of a repository"): the npm
// arguments, run at the package's install top (once for the plugins sharing it), the command overridable; a failure
// and an abort reject; git dependencies with a ref, a plugin inside a repository of several reached by path;
// repositories installed from git and npm (chord.plugins, scope folders, the refusals, claims and cleanup); the fetch
// alone (`fetchPlugin`: nothing read, run or installed; an npm package's unpacked size bounded before extraction,
// refused with `FetchRefused` `unpacked_too_large`; an
// abort kills the command's whole process group). Git repositories and tarballs are local: no network.

import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readlinkSync } from "node:fs";
import { mkdir, readdir, readFile, realpath, symlink, utimes, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { gzipSync } from "node:zlib";
import { describe, expect, it, vi } from "vitest";
import { BACKGROUND_CONTEXT as context, withCancel } from "../../../src/context/index.ts";
import {
	buildFacet,
	discoverPlugins,
	FetchRefused,
	fetchPlugin,
	installDependencies,
	installPlugin,
} from "../../../src/node/plugins/index.ts";
import { rejection } from "../../support.ts";
import { gitRepository, KINDS, tempRoot, writeFiles, writePlugin } from "./support.ts";

/** A fake npm (a Node script) that records its arguments and directory, and exits with `code` after `delayMs`. */
async function fakeNpm(dir: string, code: number, delayMs = 0): Promise<readonly string[]> {
	const script = join(dir, "fake-npm.mjs");
	await writeFiles(dir, {
		"fake-npm.mjs": [
			'import { writeFileSync } from "node:fs";',
			`writeFileSync(${JSON.stringify(join(dir, "record.json"))}, JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd() }));`,
			`setTimeout(() => { if (${code} !== 0) console.error("npm said no"); process.exit(${code}); }, ${delayMs});`,
		].join("\n"),
	});
	return [process.execPath, script];
}

describe("installDependencies", () => {
	it("runs npm install without dev dependencies, peers, scripts, audit or funding, in the plugin's real directory", async () => {
		const tools = await tempRoot();
		const elsewhere = await tempRoot();
		const root = await tempRoot();
		const dir = await writePlugin(elsewhere, "deps", { "worker.ts": "" }, { dependencies: { a: "1.0.0" } });
		await symlink(dir, join(root, "deps"));
		const { plugins } = await discoverPlugins([root], { kinds: KINDS }, context);
		await installDependencies(plugins[0]!, context, { npmCommand: await fakeNpm(tools, 0) });
		expect(JSON.parse(await readFile(join(tools, "record.json"), "utf8"))).toEqual({
			args: ["install", "--omit=dev", "--legacy-peer-deps", "--ignore-scripts", "--no-audit", "--no-fund"],
			cwd: await realpath(dir),
		});
	});

	it("runs once at a workspace top for its members; a plugin without a package.json has nothing to install", async () => {
		const tools = await tempRoot();
		const root = await tempRoot();
		await writeFiles(join(root, "suite"), {
			"package.json": JSON.stringify({ workspaces: ["packages/*"], chord: { plugins: ["packages/*"] } }),
			"packages/polls/package.json": JSON.stringify({ dependencies: { a: "1.0.0" } }),
			"packages/polls/worker.ts": "",
		});
		await writeFiles(join(root, "bare"), { "worker.ts": "" });
		const { plugins } = await discoverPlugins([root], { kinds: KINDS }, context);
		const polls = plugins.find(({ name }) => name === "suite/packages/polls")!;
		await installDependencies(polls, context, { npmCommand: await fakeNpm(tools, 0) });
		expect(JSON.parse(await readFile(join(tools, "record.json"), "utf8")).cwd).toBe(
			join(await realpath(root), "suite"),
		);
		const bare = plugins.find(({ name }) => name === "bare")!;
		expect(await rejection(installDependencies(bare, context))).toMatchObject({
			message: 'plugin "bare" has no package.json',
		});
	});

	it("rejects with the command's output when it fails, and when the context aborts", async () => {
		const tools = await tempRoot();
		const root = await tempRoot();
		await writePlugin(root, "deps", { "worker.ts": "" });
		const { plugins } = await discoverPlugins([root], { kinds: KINDS }, context);
		const plugin = plugins[0]!;
		expect(
			await rejection(installDependencies(plugin, context, { npmCommand: await fakeNpm(tools, 1) })),
		).toMatchObject({
			message: expect.stringMatching(/^plugin "deps": .* install failed \(exit 1\): npm said no$/),
		});
		const { context: aborted, cancel } = withCancel(context);
		const running = installDependencies(plugin, aborted, { npmCommand: await fakeNpm(tools, 0, 5_000) });
		setTimeout(() => cancel(new Error("stop")), 50);
		expect(await rejection(running)).toMatchObject({ message: "stop" });
	});

	// https://github.com/earendil-works/pi/issues/8417: ssh asks for a passphrase on the terminal despite
	// GIT_TERMINAL_PROMPT.
	it("runs its commands without git or ssh prompts: ssh in batch mode, unless GIT_SSH_COMMAND names the user's ssh", async () => {
		const tools = await tempRoot();
		const root = await tempRoot();
		await writePlugin(root, "deps", { "worker.ts": "" });
		const { plugins } = await discoverPlugins([root], { kinds: KINDS }, context);
		const record = join(tools, "env.json");
		const script = `require("node:fs").writeFileSync(${JSON.stringify(record)}, JSON.stringify({ prompt: process.env.GIT_TERMINAL_PROMPT, ssh: process.env.GIT_SSH_COMMAND }))`;
		const npmCommand = [process.execPath, "-e", script, "--"];
		const seen = async (ssh: string | undefined) => {
			vi.stubEnv("GIT_SSH_COMMAND", ssh);
			try {
				await installDependencies(plugins[0]!, context, { npmCommand });
			} finally {
				vi.unstubAllEnvs();
			}
			return JSON.parse(await readFile(record, "utf8"));
		};
		expect(await seen(undefined)).toEqual({ prompt: "0", ssh: "ssh -o BatchMode=yes" });
		expect(await seen("ssh -i key")).toEqual({ prompt: "0", ssh: "ssh -i key" });
	});
});

/** The worker facet of plugin `name` under `root`, built for Node with Chord as the host package. */
async function workerOf(root: string, name: string): Promise<string> {
	const { plugins } = await discoverPlugins([root], { kinds: KINDS }, context);
	const plugin = plugins.find((each) => each.name === name)!;
	const options = { hostPackages: ["@earendil-works/chord"], platform: "node" } as const;
	const built = await buildFacet(plugin, "worker", options, context);
	if (built.kind === "failed") throw new Error(built.errors.join("\n"));
	return built.source;
}

/** A contracts package `@bob/notes` whose contract says `label`. */
function notesPackage(label: string): Record<string, string> {
	return {
		"package.json": JSON.stringify({ name: "@bob/notes", version: "1.0.0", exports: { ".": "./contract.ts" } }),
		"contract.ts": `export const label = ${JSON.stringify(label)};`,
	};
}

// npm 12 refuses git dependencies by default (`allow-git` is `none`: EALLOWGIT). Whether the installer opts in is not
// decided yet; until then these run on npm 11 and earlier only.
const NPM_REFUSES_GIT = Number(execFileSync("npm", ["--version"], { encoding: "utf8" }).split(".")[0]) >= 12;

describe("installDependencies: git dependencies (slice 12 §2)", () => {
	it.skipIf(NPM_REFUSES_GIT)(
		"installs a git dependency pinned to a commit with npm; the build inlines that commit's file",
		async () => {
			const first = await gitRepository("notes", notesPackage("notes at v1"), "v1");
			await gitRepository("notes", notesPackage("notes at v2"), "v2", first);
			const root = await tempRoot();
			await writePlugin(
				root,
				"stats",
				{ "worker.ts": 'import { label } from "@bob/notes";\nexport default { setup: () => label };' },
				{ dependencies: { "@bob/notes": `git+${first.url}#${first.commit}` } },
			);
			const { plugins } = await discoverPlugins([root], { kinds: KINDS }, context);
			await installDependencies(plugins[0]!, context);
			const source = await workerOf(root, "stats");
			expect(source).toContain("notes at v1");
			expect(source).not.toContain("notes at v2");
		},
	);

	it.skipIf(NPM_REFUSES_GIT)(
		"reaches a plugin inside a multi-plugin repository through a dependency on the whole repository, by path",
		async () => {
			const repository = await gitRepository(
				"plugins",
				{
					"package.json": JSON.stringify({
						name: "@bob/plugins",
						version: "1.0.0",
						chord: { plugins: ["notes"] },
					}),
					"notes/package.json": JSON.stringify({ name: "@bob/notes" }),
					"notes/contract.ts": 'export const label = "notes inside a repository of several";',
				},
				"v1",
			);
			const root = await tempRoot();
			await writePlugin(
				root,
				"stats",
				{
					"worker.ts":
						'import { label } from "@bob/plugins/notes/contract.ts";\nexport default { setup: () => label };',
				},
				{ dependencies: { "@bob/plugins": `git+${repository.url}#${repository.commit}` } },
			);
			const { plugins } = await discoverPlugins([root], { kinds: KINDS }, context);
			await installDependencies(plugins[0]!, context);
			expect(await workerOf(root, "stats")).toContain("notes inside a repository of several");
		},
	);
});

describe("installPlugin (slice 12 §5)", () => {
	it("clones a repository whose top is a plugin into <root>/<repository>, at a tag, and installs its dependencies", async () => {
		const repository = await gitRepository(
			"hello",
			{ "package.json": JSON.stringify({ name: "@bob/hello" }), "worker.ts": "export default { setup: () => {} };" },
			"v1",
		);
		const root = await tempRoot();
		const tools = await tempRoot();
		const npmCommand = await fakeNpm(tools, 0);
		expect(
			await installPlugin({ kind: "git", git: repository.url, ref: "v1" }, root, KINDS, context, {
				npmCommand,
			}),
		).toEqual(["hello"]);
		expect(JSON.parse(await readFile(join(tools, "record.json"), "utf8")).cwd).toBe(
			await realpath(join(root, "hello")),
		);
		// No updating in place.
		expect(
			await rejection(
				installPlugin({ kind: "git", git: repository.url, ref: "v1" }, root, KINDS, context, { npmCommand }),
			),
		).toMatchObject({
			message: `installPlugin: ${join(root, "hello")} exists already`,
		});
	});

	it("clones a repository of several plugins (its chord.plugins), pinned to a commit; installs their one package.json once", async () => {
		const first = await gitRepository(
			"bob-plugins",
			{
				"package.json": JSON.stringify({ dependencies: { a: "1.0.0" }, chord: { plugins: ["notes", "search"] } }),
				"notes/worker.ts": "",
				"search/worker.ts": "",
			},
			"v1",
		);
		await gitRepository("bob-plugins", { "later/worker.ts": "" }, "v2", first);
		const root = await tempRoot();
		const tools = await tempRoot();
		const names = await installPlugin({ kind: "git", git: first.url, ref: first.commit }, root, KINDS, context, {
			npmCommand: await fakeNpm(tools, 0),
		});
		expect([...names].sort()).toEqual(["bob-plugins/notes", "bob-plugins/search"]);
		expect(JSON.parse(await readFile(join(tools, "record.json"), "utf8")).cwd).toBe(
			await realpath(join(root, "bob-plugins")),
		);
		const { plugins } = await discoverPlugins([root], { kinds: KINDS }, context);
		expect(plugins.map(({ name }) => name)).toEqual(["bob-plugins/notes", "bob-plugins/search"]);
	});

	it("refuses to install into a root that is one repository", async () => {
		const repository = await gitRepository("hello", { "worker.ts": "" }, "v1");
		const root = await tempRoot();
		await writeFiles(root, { "package.json": JSON.stringify({ chord: { plugins: ["*"] } }) });
		expect(
			await rejection(installPlugin({ kind: "git", git: repository.url, ref: "v1" }, root, KINDS, context)),
		).toMatchObject({
			message: `installPlugin: ${root} is one repository (its package.json lists its plugins)`,
		});
	});

	it("refuses a repository whose listed folders overlap through an in-repository link, as discovery does", async () => {
		const first = await gitRepository(
			"suite",
			{ "package.json": JSON.stringify({ chord: { plugins: ["a", "alias"] } }), "a/server.ts": "" },
			"v1",
		);
		await symlink("a", join(first.work, "alias"), "dir");
		const next = await gitRepository("suite", {}, "v2", first);
		const root = await tempRoot();
		const installing = installPlugin({ kind: "git", git: next.url, ref: "v2" }, root, ["server"], context, {
			npmCommand: [process.execPath, "-e", "process.exit(0)", "--"],
		});
		expect(await rejection(installing)).toMatchObject({
			message: expect.stringMatching(/plugin "suite\/alias" overlaps plugin "suite\/a"/),
		});
		expect((await discoverPlugins([root], { kinds: ["server"] }, context)).plugins).toEqual([]);
	});

	it("refuses a root whose own package.json can't be read", async () => {
		const repository = await gitRepository("hello", { "worker.ts": "" }, "v1");
		const root = await tempRoot();
		await writeFiles(root, { "package.json": "{" });
		expect(
			await rejection(installPlugin({ kind: "git", git: repository.url, ref: "v1" }, root, KINDS, context)),
		).toMatchObject({ message: expect.stringMatching(/^installPlugin: .*: package\.json: /) });
	});

	it("installs an npm package (here a local tarball) into <root>/<name>", async () => {
		const source = await tempRoot();
		await writeFiles(source, {
			"package.json": JSON.stringify({ name: "@bob/clock", version: "1.2.0" }),
			"worker.ts": "export default { setup: () => {} };",
		});
		const packed = execFileSync("npm", ["pack", "--silent", "--pack-destination", source], {
			cwd: source,
			encoding: "utf8",
		}).trim();
		const root = await tempRoot();
		const names = await installPlugin(
			{ kind: "npm", npm: "@bob/clock", version: `file:${join(source, packed)}` },
			root,
			KINDS,
			context,
		);
		expect(names).toEqual(["@bob/clock"]);
		expect(JSON.parse(await readFile(join(root, "@bob", "clock", "package.json"), "utf8"))).toMatchObject({
			version: "1.2.0",
		});
	});

	it("finds the packed tarball whatever npm prints (npm 12's output by package name)", async () => {
		const source = await tempRoot();
		await writeFiles(source, {
			"package.json": JSON.stringify({ name: "@bob/clock", version: "1.2.0" }),
			"worker.ts": "export default { setup: () => {} };",
		});
		const packed = execFileSync("npm", ["pack", "--silent", "--pack-destination", source], {
			cwd: source,
			encoding: "utf8",
		}).trim();
		// npm 12 as installPlugin runs it: `pack` copies the tarball to --pack-destination and prints it by name; `install`
		// (the dependencies) does nothing.
		const tools = await tempRoot();
		const script = join(tools, "npm12.mjs");
		await writeFiles(tools, {
			"npm12.mjs": [
				'import { copyFileSync } from "node:fs";',
				'import { join } from "node:path";',
				"const args = process.argv.slice(2);",
				'if (args[0] === "pack") {',
				'\tconst destination = args[args.indexOf("--pack-destination") + 1];',
				`\tcopyFileSync(${JSON.stringify(join(source, packed))}, join(destination, ${JSON.stringify(packed)}));`,
				`\tconsole.log(JSON.stringify({ "@bob/clock": { name: "@bob/clock", filename: ${JSON.stringify(packed)} } }));`,
				"}",
			].join("\n"),
		});
		const root = await tempRoot();
		const npmCommand = [process.execPath, script];
		expect(
			await installPlugin({ kind: "npm", npm: "@bob/clock", version: "1.2.0" }, root, KINDS, context, {
				npmCommand,
			}),
		).toEqual(["@bob/clock"]);
		expect(JSON.parse(await readFile(join(root, "@bob", "clock", "package.json"), "utf8"))).toMatchObject({
			version: "1.2.0",
		});
	});

	it("installs exactly the folders a repository's chord.plugins lists", async () => {
		const repository = await gitRepository(
			"bob-plugins",
			{
				"package.json": JSON.stringify({ chord: { plugins: ["plugins/*", "!plugins/draft"] } }),
				"plugins/notes/worker.ts": "",
				"plugins/draft/worker.ts": "",
				"tools/worker.ts": "",
			},
			"v1",
		);
		const root = await tempRoot();
		const tools = await tempRoot();
		const names = await installPlugin({ kind: "git", git: repository.url, ref: "v1" }, root, KINDS, context, {
			npmCommand: await fakeNpm(tools, 0),
		});
		expect(names).toEqual(["bob-plugins/plugins/notes"]);
	});

	it("refuses a ref, a repository and a package name an option could hide in (Sol P1)", async () => {
		const repository = await gitRepository("hello", { "package.json": "{}", "worker.ts": "" }, "v1");
		const root = await tempRoot();
		const marker = join(root, "..", "upload-pack-ran");
		for (const source of [
			{ kind: "git", git: repository.url, ref: `--upload-pack=touch ${marker}` },
			{ kind: "git", git: "--upload-pack=x", ref: "v1" },
			{ kind: "npm", npm: "--registry=http://evil", version: "1.0.0" },
			{ kind: "npm", npm: "x", version: "--foreground-scripts" },
			{ kind: "npm", npm: "../escaped", version: "1.0.0" },
		] as const) {
			expect(await rejection(installPlugin(source, root, KINDS, context))).toMatchObject({
				message: expect.stringMatching(/^installPlugin: .* (is refused|is not an npm package name)$/),
			});
		}
		expect(await readdir(root)).toEqual([]);
		expect(await readdir(join(root, "..")).then((names) => names.includes("upload-pack-ran"))).toBe(false);
	});

	it("refuses a plugin name another root has, also one its claim would shadow in a stack, and leaves nothing behind (Opus M4; ERNDL-1839)", async () => {
		const first = await tempRoot();
		const root = await tempRoot();
		await writePlugin(first, "alpha", { "worker.ts": "" });
		const repository = await gitRepository("alpha", { "worker.ts": "" }, "v1");
		const roots = [first, root];
		expect(
			await rejection(
				installPlugin({ kind: "git", git: repository.url, ref: "v1" }, root, KINDS, context, { roots }),
			),
		).toMatchObject({
			message: `installPlugin: plugin "alpha" is in ${join(await realpath(first), "alpha")} already`,
		});
		expect(await readdir(root)).toEqual([]);
		// Into the more specific root of a stack: its own empty claim of "alpha" shadows the other root's, still refused.
		const stacked = [root, first].map((path) => ({ path, stack: "owner" }));
		expect(
			await rejection(
				installPlugin({ kind: "git", git: repository.url, ref: "v1" }, root, KINDS, context, { roots: stacked }),
			),
		).toMatchObject({
			message: `installPlugin: plugin "alpha" is in ${join(await realpath(first), "alpha")} already`,
		});
		expect(await readdir(root)).toEqual([]);
	});

	it("claims its directory first: of two concurrent installs one wins, the other removes nothing of it (Sol)", async () => {
		const repository = await gitRepository("hello", { "package.json": "{}", "worker.ts": "" }, "v1");
		const root = await tempRoot();
		const tools = await tempRoot();
		const npmCommand = await fakeNpm(tools, 0);
		const both = await Promise.allSettled([
			installPlugin({ kind: "git", git: repository.url, ref: "v1" }, root, KINDS, context, { npmCommand }),
			installPlugin({ kind: "git", git: repository.url, ref: "v1" }, root, KINDS, context, { npmCommand }),
		]);
		expect(both.map((each) => each.status).sort()).toEqual(["fulfilled", "rejected"]);
		expect(both.find((each) => each.status === "rejected")).toMatchObject({
			reason: { message: `installPlugin: ${join(root, "hello")} exists already` },
		});
		expect(await readdir(join(root, "hello"))).toContain("package.json");
	});

	it("removes the scope directory it made when a scoped npm install fails (Opus L2)", async () => {
		const root = await tempRoot();
		const tools = await tempRoot();
		expect(
			await rejection(
				installPlugin({ kind: "npm", npm: "@bob/notes", version: "1.0.0" }, root, KINDS, context, {
					npmCommand: await fakeNpm(tools, 1),
				}),
			),
		).toMatchObject({ message: expect.stringContaining("pack @bob/notes@1.0.0 failed") });
		expect(await readdir(root)).toEqual([]);
	});

	it("removes staging directories an install crashed out of, once an hour old (Opus N6)", async () => {
		const repository = await gitRepository("hello", { "package.json": "{}", "worker.ts": "" }, "v1");
		const root = await tempRoot();
		await mkdir(join(root, ".chord-install-old"));
		await mkdir(join(root, ".chord-install-recent"));
		const hourAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
		await utimes(join(root, ".chord-install-old"), hourAgo, hourAgo);
		const tools = await tempRoot();
		await installPlugin({ kind: "git", git: repository.url, ref: "v1" }, root, KINDS, context, {
			npmCommand: await fakeNpm(tools, 0),
		});
		expect((await readdir(root)).sort()).toEqual([".chord-install-recent", "hello"]);
	});

	it("removes what arrived when it holds no plugin", async () => {
		const repository = await gitRepository("empty", { "readme.md": "" }, "v1");
		const root = await tempRoot();
		expect(
			await rejection(installPlugin({ kind: "git", git: repository.url, ref: "v1" }, root, KINDS, context)),
		).toMatchObject({
			message: expect.stringMatching(
				/^installPlugin: .*empty: no plugin found: list your plugins in chord\.plugins$/,
			),
		});
		expect(await readdir(root)).toEqual([]);
	});
});

/** A gzipped tarball `<dir>/fixture.tgz` of a package with a `size`-byte file (its archive a little larger). */
async function tarballOf(dir: string, size: number): Promise<string> {
	await writeFiles(dir, { "package/package.json": "{}", "package/blob.txt": "x".repeat(size) });
	execFileSync("tar", ["-czf", "fixture.tgz", "package"], { cwd: dir });
	return join(dir, "fixture.tgz");
}

/**
 * A fake npm whose `pack` copies `tarball` into its `--pack-destination` as `packed` (a module-level `const packed` the
 * script declares), then runs `then` (code using it), and prints `stdout` (npm's own output is never read), recording
 * its arguments.
 */
async function packingNpm(dir: string, tarball: string, stdout = "", then = ""): Promise<readonly string[]> {
	const script = join(dir, "pack-npm.mjs");
	await writeFiles(dir, {
		"stdout.txt": stdout,
		"pack-npm.mjs": [
			'import { chmodSync, copyFileSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";',
			'import { join } from "node:path";',
			"const args = process.argv.slice(2);",
			`writeFileSync(${JSON.stringify(join(dir, "args.json"))}, JSON.stringify(args));`,
			'const packed = join(args[args.indexOf("--pack-destination") + 1], "bob-clock-1.2.0.tgz");',
			`copyFileSync(${JSON.stringify(tarball)}, packed);`,
			then,
			`process.stdout.write(readFileSync(${JSON.stringify(join(dir, "stdout.txt"))}));`,
		].join("\n"),
	});
	return [process.execPath, script];
}

/** A tar header for `name` with `size` (a number written in octal, or a field's text as is) and entry type `type`. */
function tarHeader(name: string, size: number | string, type: string): Buffer {
	const header = Buffer.alloc(512);
	header.write(name, 0, "latin1");
	header.write("0000644\0", 100, "latin1");
	header.write(typeof size === "number" ? `${size.toString(8).padStart(11, "0")}\0` : `${size}\0`, 124, "latin1");
	header.write(type, 156, "latin1");
	header.write("ustar\u000000", 257, "latin1");
	header.fill(0x20, 148, 156);
	let sum = 0;
	for (const byte of header) sum += byte;
	header.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148, "latin1");
	return header;
}

/** `data` padded to whole tar blocks. */
function block(data: Buffer): Buffer {
	return Buffer.concat([data, Buffer.alloc((512 - (data.length % 512)) % 512)]);
}

describe("fetchPlugin", () => {
	it("writes a git repository at a ref into the folder and nothing else: no discovery, no dependencies", async () => {
		const repository = await gitRepository(
			"empty",
			{ "package.json": JSON.stringify({ dependencies: { "left-pad": "1.0.0" } }), "readme.md": "" },
			"v1",
		);
		const parent = await tempRoot();
		const dir = join(parent, "package");
		await fetchPlugin({ kind: "git", git: repository.url, ref: "v1" }, dir, context);
		expect((await readdir(dir)).sort()).toEqual([".git", "package.json", "readme.md"]);
		expect(await readdir(parent)).toEqual(["package"]);
	});

	it("packs an npm package without its scripts, refuses one over the bound before extracting it", async () => {
		const tools = await tempRoot();
		const parent = await tempRoot();
		const dir = join(parent, "package");
		const npmCommand = await packingNpm(tools, await tarballOf(await tempRoot(), 300));
		const fetching = fetchPlugin({ kind: "npm", npm: "@bob/clock", version: "1.2.0" }, dir, context, {
			npmCommand,
			maxUnpackedBytes: 1000,
		});
		const refused = await rejection(fetching);
		expect(refused).toBeInstanceOf(FetchRefused);
		expect(refused).toMatchObject({
			reason: "unpacked_too_large",
			max: 1000,
			message: expect.stringMatching(/pack @bob\/clock@1\.2\.0: unpacks to more than 1000 bytes$/),
		});
		expect(JSON.parse(await readFile(join(tools, "args.json"), "utf8"))).toContain("--ignore-scripts");
		expect(await readdir(parent)).toEqual([]);
	});

	it("extracts an npm package within the bound, never reading what npm printed (a large file list)", async () => {
		const tools = await tempRoot();
		const parent = await tempRoot();
		const dir = join(parent, "package");
		const files = JSON.stringify([
			{ filename: "x.tgz", files: Array.from({ length: 40_000 }, (_, i) => ({ path: `f${i}` })) },
		]);
		const npmCommand = await packingNpm(tools, await tarballOf(await tempRoot(), 300), files);
		await fetchPlugin({ kind: "npm", npm: "@bob/clock", version: "1.2.0" }, dir, context, {
			npmCommand,
			maxUnpackedBytes: 64 * 1024,
		});
		expect((await readdir(dir)).sort()).toEqual(["blob.txt", "package.json"]);
		expect(await readdir(parent)).toEqual(["package"]);
	});

	it("takes a relative folder from the working directory, a local tarball too", async () => {
		const source = await tempRoot();
		await writeFiles(source, {
			"package.json": JSON.stringify({ name: "@bob/clock", version: "1.2.0" }),
			"worker.ts": "export default { setup: () => {} };",
		});
		const packed = execFileSync("npm", ["pack", "--silent", "--pack-destination", source], {
			cwd: source,
			encoding: "utf8",
		}).trim();
		const parent = await tempRoot();
		const relativeDir = relative(process.cwd(), join(parent, "package"));
		await fetchPlugin(
			{ kind: "npm", npm: "@bob/clock", version: `file:${join(source, packed)}` },
			relativeDir,
			context,
			{
				maxUnpackedBytes: 1024 * 1024,
			},
		);
		expect((await readdir(join(parent, "package"))).sort()).toEqual(["package.json", "worker.ts"]);
		expect(await readdir(parent)).toEqual(["package"]);
	});

	it("claims its folder first: an existing one is refused and left as it is; of two fetches into one, one wins", async () => {
		const repository = await gitRepository("hello", { "worker.ts": "" }, "v1");
		const parent = await tempRoot();
		await writeFiles(parent, { "kept/keep.txt": "mine" });
		expect(
			await rejection(fetchPlugin({ kind: "git", git: repository.url, ref: "v1" }, join(parent, "kept"), context)),
		).toMatchObject({ code: "EEXIST" });
		expect(await readFile(join(parent, "kept", "keep.txt"), "utf8")).toBe("mine");
		const dir = join(parent, "both");
		const both = await Promise.allSettled([
			fetchPlugin({ kind: "git", git: repository.url, ref: "v1" }, dir, context),
			fetchPlugin({ kind: "git", git: repository.url, ref: "v1" }, dir, context),
		]);
		expect(both.map((each) => each.status).sort()).toEqual(["fulfilled", "rejected"]);
		expect((await readdir(dir)).sort()).toEqual([".git", "worker.ts"]);
	});

	it("removes the folder it made when the fetch fails", async () => {
		const parent = await tempRoot();
		const missing = `file://${join(parent, "no-such.git")}`;
		expect(
			await rejection(fetchPlugin({ kind: "git", git: missing, ref: "v1" }, join(parent, "p"), context)),
		).toMatchObject({
			message: expect.stringMatching(/^git clone of .* failed \(exit \d+\): /),
		});
		expect(await readdir(parent)).toEqual([]);
	});

	it("bounds a package by its archive's bytes decompressed, whatever its tar headers say (a pax size, a non-octal size)", async () => {
		// A pax record giving the next file 1,000,000 bytes over a ustar size of 0: GNU tar writes them all.
		const pax = Buffer.from("16 size=1000000\n");
		const withPax = [
			tarHeader("PaxHeader/big", pax.length, "x"),
			block(pax),
			tarHeader("big", 0, "0"),
			Buffer.alloc(1_000_000),
		];
		// A size field that isn't octal before a large file.
		const nonOctal = [tarHeader("a", "9", "0"), tarHeader("big", 1_000_000, "0"), Buffer.alloc(1_000_000)];
		for (const blocks of [withPax, nonOctal]) {
			const tools = await tempRoot();
			await writeFile(join(tools, "bomb.tgz"), gzipSync(Buffer.concat([...blocks, Buffer.alloc(1024)])));
			const parent = await tempRoot();
			const npmCommand = await packingNpm(tools, join(tools, "bomb.tgz"));
			const fetching = fetchPlugin({ kind: "npm", npm: "clock", version: "1.0.0" }, join(parent, "p"), context, {
				npmCommand,
				maxUnpackedBytes: 100_000,
			});
			expect(await rejection(fetching)).toMatchObject({ reason: "unpacked_too_large", max: 100_000 });
			expect(await readdir(parent)).toEqual([]);
		}
	});

	it("rejects a packed file that is no tar archive at its extraction, leaving nothing behind", async () => {
		const tools = await tempRoot();
		await writeFile(join(tools, "junk.tgz"), gzipSync(Buffer.from("not a tar archive at all. ".repeat(100))));
		const parent = await tempRoot();
		const npmCommand = await packingNpm(tools, join(tools, "junk.tgz"));
		expect(
			await rejection(
				fetchPlugin({ kind: "npm", npm: "clock", version: "1.0.0" }, join(parent, "p"), context, {
					npmCommand,
					maxUnpackedBytes: 100_000,
				}),
			),
		).toMatchObject({ message: expect.stringMatching(/^extracting clock failed \(exit \d+\)/) });
		expect(await readdir(parent)).toEqual([]);
	});

	it("rejects a packed file it can't read (missing, or unreadable) or that isn't gzip", async () => {
		const tools = await tempRoot();
		await writeFile(join(tools, "plain.tgz"), "not gzip");
		const cases: readonly [string, string, RegExp][] = [
			["a missing file", 'rmSync(packed); symlinkSync("/nonexistent-roam-test", packed);', /ENOENT/],
			["not gzip", `copyFileSync(${JSON.stringify(join(tools, "plain.tgz"))}, packed);`, /incorrect header check/],
			...(process.getuid?.() === 0
				? []
				: [["an unreadable file", "chmodSync(packed, 0);", /EACCES/] as [string, string, RegExp]]),
		];
		for (const [what, then, expected] of cases) {
			const parent = await tempRoot();
			const npmCommand = await packingNpm(tools, join(tools, "plain.tgz"), "", then);
			const fetching = fetchPlugin({ kind: "npm", npm: "clock", version: "1.0.0" }, join(parent, "p"), context, {
				npmCommand,
				maxUnpackedBytes: 1000,
			});
			expect(await rejection(fetching), what).toMatchObject({
				message: expect.stringMatching(
					new RegExp(` pack clock@1\\.0\\.0: the packed archive can't be read: .*${expected.source}`),
				),
			});
			expect(await readdir(parent), what).toEqual([]);
		}
	});

	it.skipIf(process.platform !== "linux")(
		"closes the packed file when it stops past the bound, an archive larger than the read-ahead too",
		async () => {
			const tools = await tempRoot();
			await writeFile(join(tools, "large.tgz"), gzipSync(randomBytes(1024 * 1024)));
			const npmCommand = await packingNpm(tools, join(tools, "large.tgz"));
			const parents: string[] = [];
			for (let attempt = 0; attempt < 3; attempt++) {
				const parent = await tempRoot();
				parents.push(parent);
				const fetching = fetchPlugin({ kind: "npm", npm: "clock", version: "1.0.0" }, join(parent, "p"), context, {
					npmCommand,
					maxUnpackedBytes: 300,
				});
				expect(await rejection(fetching)).toMatchObject({ message: expect.stringMatching(/more than 300 bytes$/) });
			}
			// The listing's own descriptor is gone by the time it is read: only links that still resolve count.
			const open = (await readdir("/proc/self/fd")).flatMap((fd) => {
				try {
					return [readlinkSync(join("/proc/self/fd", fd), { encoding: "utf8" })];
				} catch {
					return [];
				}
			});
			expect(open.filter((target) => parents.some((parent) => target.startsWith(parent)))).toEqual([]);
		},
	);

	it("refuses a source option before running anything", async () => {
		const parent = await tempRoot();
		expect(
			await rejection(fetchPlugin({ kind: "git", git: "--upload-pack=x", ref: "v1" }, join(parent, "p"), context)),
		).toMatchObject({ message: 'fetchPlugin: repository "--upload-pack=x" is refused' });
		expect(await readdir(parent)).toEqual([]);
	});

	it.skipIf(process.platform === "win32")(
		"an abort kills the command's whole process group and awaits it before removing the folder",
		async () => {
			const tools = await tempRoot();
			const pidFile = join(tools, "grandchild.pid");
			// npm that starts a long child of its own (as npm runs git or tar), which writes its pid.
			const grandchild = `require("node:fs").writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); setTimeout(() => {}, 60_000);`;
			const script = join(tools, "slow-npm.mjs");
			await writeFiles(tools, {
				"slow-npm.mjs": [
					'import { spawn } from "node:child_process";',
					`spawn(process.execPath, ["-e", ${JSON.stringify(grandchild)}], { stdio: "inherit" });`,
					"setTimeout(() => {}, 60_000);",
				].join("\n"),
			});
			const parent = await tempRoot();
			const { context: aborted, cancel } = withCancel(context);
			const fetching = fetchPlugin({ kind: "npm", npm: "clock", version: "1.0.0" }, join(parent, "p"), aborted, {
				npmCommand: [process.execPath, script],
			});
			const pid = Number(await vi.waitFor(() => readFile(pidFile, "utf8"), { timeout: 10_000 }));
			cancel(new Error("stop"));
			expect(await rejection(fetching)).toMatchObject({ message: "stop" });
			// The grandchild held the command's output: the fetch settled only once it was gone (reaped soon after).
			await vi.waitFor(() => expect(() => process.kill(pid, 0)).toThrow(/ESRCH/), { timeout: 10_000 });
			expect(await readdir(parent)).toEqual([]);
		},
	);
});
