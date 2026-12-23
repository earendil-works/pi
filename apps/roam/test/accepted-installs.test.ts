// Apply accepts the install (`src/accepted-installs.ts`), its judge over files on disk and a stand-in of Chord's
// `acceptInstall` that asks it for each install top given: a top is accepted without a `package-lock.json`, or when the
// lockfile's entry of each of its packages lists that `package.json`'s dependencies (each field; a workspace by its own
// entry); a lockfile that can't be parsed is no evidence; a `chord.external` package installed at another version than
// first seen keeps its top marked and its sharers are told as needing a restart, one at the same version or listed
// since the last discovery (bundled until then) does not.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { type Context, BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import type { AcceptInstall, Plugin } from "@earendil-works/chord/plugins";
import { AcceptedInstalls } from "../src/accepted-installs.ts";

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

/** A discovered plugin `name` whose package is at `dir`, installing at `top`, listing `external` packages. */
function found(name: string, dir: string, top: string, external: readonly string[] = []): Plugin {
	return {
		name,
		dir,
		root,
		repo: top,
		required: false,
		layout: "directory",
		facets: { server: join(dir, "server.ts") },
		package: { dir, top, dependencies: [], external, hash: "h" },
	};
}

/**
 * Accepting installs over a stand-in of Chord's `acceptInstall` judging each of `tops` (its sharers): what it answered
 * per top, and the plugins told as needing a restart after each Apply.
 */
function accepting(tops: readonly (readonly Plugin[])[]) {
	const verdicts: boolean[][] = [];
	const restarts: string[][] = [];
	const plugins = {
		acceptInstall: async (accept: AcceptInstall, ctx: Context) => {
			const answered: boolean[] = [];
			for (const sharers of tops) answered.push(await accept(sharers[0]!.package!.top, sharers, ctx));
			verdicts.push(answered);
		},
	};
	const installs = new AcceptedInstalls();
	const accept = async () => restarts.push([...(await installs.accept(plugins, context))].sort());
	return { installs, accept, verdicts, restarts };
}

/** A lockfile at a top: `packages` its entries by path. */
const lock = (packages: Readonly<Record<string, unknown>>) => ({ lockfileVersion: 3, packages });

describe("npm's lockfile as evidence", () => {
	it("accepts a top without a package-lock.json", async () => {
		await write(root, { "a/package.json": { dependencies: { lib: "2" } } });
		const { accept, verdicts } = accepting([[found("a", join(root, "a"), join(root, "a"))]]);
		await accept();
		assert.deepEqual(verdicts, [[true]]);
	});

	it("accepts a package.json npm installed, each dependency field compared; refuses one it has not seen yet", async () => {
		const manifest = {
			dependencies: { lib: "2" },
			devDependencies: { tool: "1" },
			optionalDependencies: { opt: "1" },
			peerDependencies: { host: "^1" },
		};
		await write(root, {
			"a/package.json": manifest,
			"a/package-lock.json": lock({ "": { name: "a", ...manifest } }),
			"b/package.json": { ...manifest, devDependencies: { tool: "2" } },
			"b/package-lock.json": lock({ "": manifest }),
			"c/package.json": { dependencies: { lib: "2", more: "1" } },
			"c/package-lock.json": lock({ "": { dependencies: { lib: "2" } } }),
		});
		const { accept, verdicts } = accepting(
			["a", "b", "c"].map((name) => [found(name, join(root, name), join(root, name))]),
		);
		await accept();
		assert.deepEqual(verdicts, [[true, false, false]]);
	});

	it("matches a workspace by its own entry in the top's lockfile, and the top by its root entry", async () => {
		const top = join(root, "suite");
		await write(top, {
			"package.json": { workspaces: ["one"] },
			"one/package.json": { dependencies: { lib: "2" } },
		});
		const sharers = [found("suite/one", join(top, "one"), top)];
		const { accept, verdicts } = accepting([sharers]);
		await write(top, { "package-lock.json": lock({ "": {}, one: { dependencies: { lib: "1" } } }) });
		await accept();
		await write(top, { "package-lock.json": lock({ "": {}, one: { dependencies: { lib: "2" } } }) });
		await accept();
		assert.deepEqual(verdicts, [[false], [true]]);
	});

	it("takes a lockfile that can't be parsed (npm writing it) as no evidence", async () => {
		await write(root, { "a/package.json": {}, "a/package-lock.json": '{"packages": {' });
		const { accept, verdicts } = accepting([[found("a", join(root, "a"), join(root, "a"))]]);
		await accept();
		assert.deepEqual(verdicts, [[false]]);
	});
});

describe("chord.external: a restart only for another version than Node loaded", () => {
	/** `lib` installed at `version` under `dir`'s `node_modules`. */
	const lib = (version: string) => ({ "node_modules/lib/package.json": { name: "lib", version } });

	it("accepts an external package at the version first seen; one installed at another keeps its top for a restart", async () => {
		const top = join(root, "suite");
		await write(top, { "package.json": {}, ...lib("1.0.0") });
		// A switched-off sharer listing it counts too: switched on again, it would run the version Node loaded.
		const sharers = [found("suite/off", top, top, ["lib"]), found("suite/plain", top, top)];
		const { installs, accept, verdicts, restarts } = accepting([sharers]);
		installs.seen(sharers);
		await accept();
		await write(top, lib("2.0.0"));
		await accept();
		await write(top, lib("1.0.0"));
		await accept();
		assert.deepEqual(
			{ verdicts, restarts },
			{ verdicts: [[true], [false], [true]], restarts: [[], ["suite/off", "suite/plain"], []] },
		);
	});

	it("resolves an external package as Node does: the package's own node_modules, then the folders above it", async () => {
		const top = join(root, "suite");
		await write(top, { "package.json": { workspaces: ["native"] }, "native/package.json": {}, ...lib("1.0.0") });
		const sharers = [found("suite/native", join(top, "native"), top, ["lib"])];
		const { installs, accept, verdicts } = accepting([sharers]);
		installs.seen(sharers);
		await write(join(top, "native"), lib("1.0.0"));
		await accept();
		assert.deepEqual(verdicts, [[true]], "the same version, now in the workspace's own node_modules");
	});

	it("accepts a package listed as external since the last discovery: it was bundled, Node never loaded it", async () => {
		const top = join(root, "a");
		await write(top, { "package.json": {}, ...lib("1.0.0") });
		const before = [found("a", top, top)];
		const after = [found("a", top, top, ["lib"])];
		const { installs, accept, verdicts } = accepting([after]);
		installs.seen(before);
		await write(top, lib("2.0.0"));
		await accept();
		assert.deepEqual(verdicts, [[true]]);
	});
});
