// Apply accepts the install (`src/accepted-installs.ts`), its judge over files on disk and a stand-in of Chord's
// `acceptInstall` that asks it for each install top given, as a discovery read them: a top whose sharers (a switched-off
// one too) list `chord.external` packages is never accepted and needs a restart; else it is accepted without a
// `package-lock.json`, or when the bytes discovery read are on disk, each `package.json`'s dependency fields are its
// lockfile entry's (a workspace by its own entry, a name in both `dependencies` and `optionalDependencies` optional
// alone) and the lockfile is what npm installed (`node_modules/.package-lock.json`); a lockfile without packages counts
// only as npm 6's; one that can't be parsed is no evidence. `restartOnly` names the plugins of a discovery whose top a
// sharer lists `chord.external` at.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { type Context, BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import { type AcceptInstall, type Plugin, packageHashOf } from "@earendil-works/chord/plugins";
import { acceptInstalls, restartOnly } from "../src/accepted-installs.ts";

let root: string;

beforeEach(async () => {
	root = await mkdtemp(join(tmpdir(), "pi-roam-accepted-"));
});

afterEach(async () => {
	await rm(root, { recursive: true, force: true });
});

/** Writes `files` (relative paths to text, or JSON values) under `dir`. */
async function write(dir: string, files: Readonly<Record<string, unknown>>): Promise<void> {
	for (const [path, value] of Object.entries(files)) {
		const file = join(dir, path);
		await mkdir(dirname(file), { recursive: true });
		await writeFile(file, typeof value === "string" ? value : JSON.stringify(value));
	}
}

/**
 * Plugin `name` as a discovery finds it now: its package at `dir`, installing at `top`, listing `external` packages,
 * hashed from the `package.json` files on disk.
 */
async function found(name: string, dir: string, top: string, external: readonly string[] = []): Promise<Plugin> {
	const bytes = (at: string) => readFile(join(at, "package.json"));
	const hash = packageHashOf(await bytes(dir), top === dir ? undefined : await bytes(top));
	return {
		name,
		dir,
		root,
		repo: top,
		required: false,
		layout: "directory",
		facets: { server: join(dir, "server.ts") },
		package: { dir, top, dependencies: [], external, hash },
	};
}

/** A one-package plugin `name` at `root/name`, as found now. */
const single = (name: string, external: readonly string[] = []) =>
	found(name, join(root, name), join(root, name), external);

/**
 * Accepts installs over a stand-in of Chord's `acceptInstall` judging each of `tops` (its sharers): what it answered per
 * top, with what the acceptance says it left.
 */
async function accepted(tops: readonly (readonly Plugin[])[]) {
	const verdicts: boolean[] = [];
	const plugins = {
		acceptInstall: async (accept: AcceptInstall, ctx: Context) => {
			for (const sharers of tops) verdicts.push(await accept(sharers[0]!.package!.top, sharers, ctx));
		},
	};
	const left = await acceptInstalls(plugins, context);
	return { verdicts, left };
}

/** npm's lockfile at a top (`packages` its entries by path), and what npm installed of it. */
function installed(packages: Readonly<Record<string, unknown>>): Record<string, unknown> {
	const hidden = Object.fromEntries(Object.entries(packages).filter(([path]) => path !== ""));
	return {
		"package-lock.json": { lockfileVersion: 3, packages },
		"node_modules/.package-lock.json": { lockfileVersion: 3, packages: hidden },
	};
}

describe("npm's lockfiles as evidence", () => {
	it("accepts a top without a package-lock.json", async () => {
		await write(root, { "a/package.json": { dependencies: { lib: "2" } } });
		assert.deepEqual(await accepted([[await single("a")]]), { verdicts: [true], left: { waiting: [], restart: [] } });
	});

	it("accepts a package.json npm installed, each dependency field compared; refuses one it has not seen yet", async () => {
		const manifest = {
			dependencies: { lib: "2" },
			devDependencies: { tool: "1" },
			optionalDependencies: { opt: "1" },
			peerDependencies: { host: "^1" },
		};
		const lib = { "node_modules/lib": { version: "2.0.0" } };
		await write(root, {
			"a/package.json": manifest,
			...prefixed("a", installed({ "": { name: "a", ...manifest }, ...lib })),
			"b/package.json": { ...manifest, devDependencies: { tool: "2" } },
			...prefixed("b", installed({ "": manifest, ...lib })),
			"c/package.json": { dependencies: { lib: "2", more: "1" } },
			...prefixed("c", installed({ "": { dependencies: { lib: "2" } }, ...lib })),
		});
		const { verdicts, left } = await accepted([[await single("a")], [await single("b")], [await single("c")]]);
		assert.deepEqual(
			{ verdicts, left },
			{ verdicts: [true, false, false], left: { waiting: ["b", "c"], restart: [] } },
		);
	});

	it("matches a workspace by its own entry in the top's lockfile, and the top by its root entry", async () => {
		const top = join(root, "suite");
		await write(top, {
			"package.json": { workspaces: ["one"] },
			"one/package.json": { dependencies: { lib: "2" } },
		});
		const sharers = [await found("suite/one", join(top, "one"), top)];
		await write(top, installed({ "": {}, one: { dependencies: { lib: "1" } } }));
		const before = await accepted([sharers]);
		await write(top, installed({ "": {}, one: { dependencies: { lib: "2" } } }));
		const after = await accepted([sharers]);
		assert.deepEqual([before.verdicts, after.verdicts], [[false], [true]]);
	});

	it("a dependency listed in dependencies and optionalDependencies is accepted: npm locks it as optional alone", async () => {
		// What npm 11 writes for such a package.json (checked with a real npm install).
		await write(root, {
			"a/package.json": { dependencies: { lib: "2" }, optionalDependencies: { lib: "2" } },
			...prefixed(
				"a",
				installed({
					"": { optionalDependencies: { lib: "2" } },
					"node_modules/lib": { version: "2.0.0", optional: true },
				}),
			),
		});
		assert.deepEqual((await accepted([[await single("a")]])).verdicts, [true]);
	});

	it("a git pull bringing package.json and package-lock.json together is no install: npm's hidden lockfile differs", async () => {
		await write(root, {
			"a/package.json": { dependencies: { lib: "2" } },
			...prefixed("a", installed({ "": { dependencies: { lib: "1" } }, "node_modules/lib": { version: "1.0.0" } })),
		});
		// The pull: package.json and package-lock.json at 2, node_modules as npm left it at 1.
		await write(join(root, "a"), {
			"package-lock.json": {
				lockfileVersion: 3,
				packages: { "": { dependencies: { lib: "2" } }, "node_modules/lib": { version: "2.0.0" } },
			},
		});
		const pulled = await accepted([[await single("a")]]);
		await write(
			join(root, "a"),
			installed({ "": { dependencies: { lib: "2" } }, "node_modules/lib": { version: "2.0.0" } }),
		);
		const ran = await accepted([[await single("a")]]);
		assert.deepEqual([pulled.verdicts, ran.verdicts], [[false], [true]]);
	});

	it("refuses a lockfile listing packages without node_modules/.package-lock.json: nothing is installed", async () => {
		await write(root, {
			"a/package.json": { dependencies: { lib: "2" } },
			"a/package-lock.json": {
				lockfileVersion: 3,
				packages: { "": { dependencies: { lib: "2" } }, "node_modules/lib": { version: "2.0.0" } },
			},
		});
		assert.deepEqual((await accepted([[await single("a")]])).verdicts, [false]);
	});

	it("a lockfile without packages counts only as npm 6's: lockfileVersion 1 accepted, a modern one or null refused", async () => {
		await write(root, {
			"a/package.json": { dependencies: { lib: "2" } },
			"a/package-lock.json": { lockfileVersion: 1, dependencies: { lib: { version: "2.0.0" } } },
			"b/package.json": { dependencies: { lib: "2" } },
			"b/package-lock.json": { lockfileVersion: 3 },
			"c/package.json": { dependencies: { lib: "2" } },
			"c/package-lock.json": "null",
		});
		const { verdicts } = await accepted([[await single("a")], [await single("b")], [await single("c")]]);
		assert.deepEqual(verdicts, [true, false, false]);
	});

	it("takes a lockfile that can't be parsed (npm writing it) as no evidence", async () => {
		await write(root, { "a/package.json": {}, "a/package-lock.json": '{"packages": {' });
		assert.deepEqual((await accepted([[await single("a")]])).verdicts, [false]);
	});

	it("judges the bytes discovery read: a package.json written since is refused, whatever the lockfile says now", async () => {
		await write(root, { "a/package.json": { dependencies: { lib: "2" } } });
		const discovered = await single("a");
		// A revert after the discovery read it: the lockfile matches what is on disk, not what was read.
		await write(root, { "a/package.json": { dependencies: { lib: "1" } } });
		await write(
			join(root, "a"),
			installed({ "": { dependencies: { lib: "1" } }, "node_modules/lib": { version: "1.0.0" } }),
		);
		assert.deepEqual((await accepted([[discovered]])).verdicts, [false]);
	});
});

describe("chord.external: never accepted, only a restart loads it", () => {
	it("refuses a top any sharer lists chord.external at (a switched-off one too), whatever npm shows: a restart", async () => {
		const top = join(root, "suite");
		await write(top, {
			"package.json": { dependencies: { lib: "1" } },
			...installed({ "": { dependencies: { lib: "1" } }, "node_modules/lib": { version: "1.0.0" } }),
		});
		await write(root, { "plain/package.json": {} });
		const suite = [await found("suite/off", top, top, ["lib"]), await found("suite/plain", top, top)];
		const { verdicts, left } = await accepted([suite, [await single("plain")]]);
		assert.deepEqual(
			{ verdicts, left },
			{ verdicts: [false, true], left: { waiting: [], restart: ["suite/off", "suite/plain"] } },
		);
	});

	it("restartOnly names the chosen plugins whose install top a sharer lists chord.external at, an excluded one too", async () => {
		const top = join(root, "suite");
		await write(top, { "package.json": {} });
		await write(root, { "plain/package.json": {}, "native/package.json": {} });
		const discovery = {
			plugins: [await found("suite/on", top, top), await single("plain"), await single("native", ["lib"])],
			excluded: [{ plugin: await found("suite/off", top, top, ["lib"]), reason: "off" }],
		};
		assert.deepEqual([...restartOnly(discovery)].sort(), ["native", "suite/on"]);
	});
});

/** `files` under folder `dir`. */
function prefixed(dir: string, files: Readonly<Record<string, unknown>>): Record<string, unknown> {
	return Object.fromEntries(Object.entries(files).map(([path, value]) => [`${dir}/${path}`, value]));
}
