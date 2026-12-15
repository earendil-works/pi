// Whether a restart would start (`src/start-check.ts`), on a small checkout each case makes: a workspace package
// `@t/lib` built from `src/` to `dist/`, linked into `node_modules`, and two entries (the server's, the workers') that
// import its built file. Built as its lockfile says, it is ready; a source written after its build (a checkout without
// `npm run build`), a built file missing (the incident of 2026-12-15: the new base imported a `dist/` file only a build
// makes) or missing an export, a lockfile whose packages were not installed, or nothing installed, each refuses with
// the problem and what to run; an optional package npm skips on this system does not. This checkout itself is ready,
// through its real command (`--version`) and worker entry, and a release is never checked.

import assert from "node:assert/strict";
import { mkdir, rm, symlink, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { BACKGROUND_CONTEXT as context, withAbortSignal } from "@earendil-works/chord/context";
import { CHECKOUT } from "../src/install.ts";
import { type Checkout, startCheck } from "../src/start-check.ts";
import { temporaryHome, written } from "./support.ts";

/** When the fixture's sources were written; its build is 10 s later. */
const WRITTEN = new Date("2026-12-15T12:00:00.000Z");

/** When the fixture's build wrote its outputs. */
const BUILT = new Date(WRITTEN.getTime() + 10_000);

/** The lockfile's packages: the root, the workspace link and its package, and a package optional on another system. */
const LOCKED = {
	"": { name: "fixture", workspaces: ["packages/*"] },
	"node_modules/@t/lib": { resolved: "packages/lib", link: true },
	"packages/lib": { name: "@t/lib", version: "1.0.0" },
	"node_modules/@t/native-other": { version: "1.0.0", optional: true, os: ["aix"] },
};

/** The fixture checkout of case `t`, built and installed (see the file's head), removed after it. */
async function checkoutOf(t: TestContext): Promise<{ readonly checkout: Checkout; readonly root: string }> {
	const root = await temporaryHome("p4-start-check-");
	t.after(() => rm(root, { recursive: true, force: true }));
	await written(join(root, "package-lock.json"), JSON.stringify({ lockfileVersion: 3, packages: LOCKED }));
	// What npm installed: every package of the lockfile but the root and the one for another system.
	const { "": _root, "node_modules/@t/native-other": _other, ...installed } = LOCKED;
	await written(join(root, "node_modules", ".package-lock.json"), JSON.stringify({ packages: installed }));
	const lib = join(root, "packages", "lib");
	await written(
		join(lib, "package.json"),
		JSON.stringify({ name: "@t/lib", type: "module", exports: { "./*": "./dist/*" } }),
	);
	await source(lib, "x.ts", "export const x: number = 1;\n");
	await built(lib, "x.js", "export const x = 1;\n");
	await mkdir(join(root, "node_modules", "@t"), { recursive: true });
	await symlink(lib, join(root, "node_modules", "@t", "lib"));
	await written(join(root, "app", "package.json"), JSON.stringify({ type: "module" }));
	for (const entry of ["server.ts", "worker.ts"]) await entryImporting(root, entry, "x", "x.js");
	const node = (entry: string) => ({ entry: join(root, "app", entry), execArgv: [] });
	return { root, checkout: { root, server: node("server.ts"), worker: node("worker.ts") } };
}

/** Writes `@t/lib`'s source `file` with `text`, as written at `WRITTEN`. */
async function source(lib: string, file: string, text: string): Promise<void> {
	await written(join(lib, "src", file), text);
	await utimes(join(lib, "src", file), WRITTEN, WRITTEN);
}

/** Writes `@t/lib`'s built `file` with `text`, as its build wrote it at `BUILT`. */
async function built(lib: string, file: string, text: string): Promise<void> {
	await written(join(lib, "dist", file), text);
	await utimes(join(lib, "dist", file), BUILT, BUILT);
}

/** Writes the entry `entry` of the app: it imports `name` from `@t/lib`'s built `file` and prints it. */
async function entryImporting(root: string, entry: string, name: string, file: string): Promise<void> {
	await writeFile(join(root, "app", entry), `import { ${name} } from "@t/lib/${file}";\nconsole.log(${name});\n`);
}

/** The problems of `checkout`'s check: none when it is ready. */
async function problemsOf(checkout: Checkout | undefined): Promise<readonly string[]> {
	const check = await startCheck(checkout, context);
	return check.kind === "ready" ? [] : check.problems;
}

describe("a checkout's start check", () => {
	it("is ready when the checkout is installed as its lockfile says, built, and its entries load", async (t) => {
		const { checkout } = await checkoutOf(t);
		assert.deepEqual(await problemsOf(checkout), [], "ready: installed, built, loading");
	});

	it("refuses a built file older than its source, naming it and `npm run build`", async (t) => {
		const { checkout, root } = await checkoutOf(t);
		const later = new Date(BUILT.getTime() + 10_000);
		await utimes(join(root, "packages", "lib", "src", "x.ts"), later, later);
		assert.deepEqual(
			await problemsOf(checkout),
			[`built files are older than their sources (packages/lib/dist/x.js): run \`npm run build\` in ${root}`],
			"a built file older than its source refused",
		);
	});

	it("refuses a base that imports a built file no build made yet, with Node's error (the incident)", async (t) => {
		const { checkout, root } = await checkoutOf(t);
		await source(join(root, "packages", "lib"), "user-models.ts", "export const models: string[] = [];\n");
		await entryImporting(root, "server.ts", "models", "user-models.js");
		const problems = await problemsOf(checkout);
		assert.match(
			problems.join("\n"),
			/^the server's code does not load \(\S+server\.ts exited with 1\): Error \[ERR_MODULE_NOT_FOUND\]: Cannot find module '\S+dist\/user-models\.js' imported from \S+server\.ts; run `npm ci --ignore-scripts` and `npm run build` in /,
			"the missing built file refused",
		);
		assert.equal(problems.length, 1, problems.join("\n"));
	});

	it("refuses a built file that lost an export its importer needs, for the workers' entry too", async (t) => {
		const { checkout, root } = await checkoutOf(t);
		await entryImporting(root, "worker.ts", "y", "x.js");
		const problems = await problemsOf(checkout);
		assert.match(
			problems.join("\n"),
			/^the workers' code does not load \(\S+worker\.ts exited with 1\): SyntaxError: The requested module '@t\/lib\/x\.js' does not provide an export named 'y'; run `npm ci/,
			"the lost export refused",
		);
		assert.equal(problems.length, 1, problems.join("\n"));
	});

	it("refuses packages the lockfile names that npm did not install, naming `npm ci`", async (t) => {
		const { checkout, root } = await checkoutOf(t);
		const lockfile = {
			packages: { ...LOCKED, "node_modules/left-pad": { version: "1.3.0", integrity: "sha512-x" } },
		};
		await writeFile(join(root, "package-lock.json"), JSON.stringify(lockfile));
		assert.deepEqual(await problemsOf(checkout), [
			`the installed packages differ from package-lock.json (left-pad): run \`npm ci --ignore-scripts\` in ${root}`,
		]);
	});

	it("refuses an installed package of another version than the lockfile's", async (t) => {
		const { checkout, root } = await checkoutOf(t);
		const lockfile = { packages: { ...LOCKED, "packages/lib": { name: "@t/lib", version: "1.1.0" } } };
		await writeFile(join(root, "package-lock.json"), JSON.stringify(lockfile));
		assert.deepEqual(
			await problemsOf(checkout),
			[
				`the installed packages differ from package-lock.json (packages/lib): run \`npm ci --ignore-scripts\` in ${root}`,
			],
			"another version refused",
		);
	});

	it("refuses a checkout with nothing installed", async (t) => {
		const { checkout, root } = await checkoutOf(t);
		await rm(join(root, "node_modules", ".package-lock.json"));
		assert.deepEqual(await problemsOf(checkout), [
			`nothing installed in ${root} (no node_modules/.package-lock.json): run \`npm ci --ignore-scripts\` in ${root}`,
		]);
	});

	it("ends with its caller", async (t) => {
		const { checkout } = await checkoutOf(t);
		const gone = new AbortController();
		gone.abort(new Error("the caller left"));
		await assert.rejects(startCheck(checkout, withAbortSignal(gone.signal, context)), /the caller left/);
	});
});

describe("this install's start check", () => {
	it("is ready on this checkout, built: its command and worker load", async () => {
		assert.ok(CHECKOUT !== undefined, "a checkout");
		assert.deepEqual(await problemsOf(CHECKOUT), []);
	});

	it("is ready for a release, never checked", async () => {
		assert.deepEqual(await problemsOf(undefined), []);
	});
});
