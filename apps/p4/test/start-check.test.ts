// Whether a restart would start (`src/start-check.ts`), on a small checkout each case makes: a workspace package
// `@t/lib` built from `src/` to `dist/`, linked into `node_modules`, and three entries (the server's, the workers', the
// supervisor's) that import its built file. Built as its lockfile says, it is ready; a source written after its build
// (a checkout without `npm run build`), a built file missing (a base importing a `dist/` file only a build makes) or
// missing an export, a lockfile whose packages were not installed, more installed than it names, or nothing
// installed, each refuses with the problem and what to run; an optional package npm skips on this system does not. A
// supervisor that does not load refuses `p4 restart`'s check only (the server's restart keeps the running one). A file
// written while the check runs refuses it; a caller gone or the deadline passed never answers ready, also when it
// happens after every child answered; a caller gone kills a load that traps `SIGTERM`. This checkout itself is ready,
// through its real command (`--version`), worker and supervisor entries, and a release is never checked.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs, { mkdir, readFile, rm, symlink, utimes, writeFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { promisify } from "node:util";
import { BACKGROUND_CONTEXT as context, withAbortSignal } from "@earendil-works/chord/context";
import { CHECKOUT } from "../src/install.ts";
import { type Checkout, commandStartCheck, startCheck } from "../src/start-check.ts";
import { temporaryHome, written } from "./support.ts";
import { deadlines, eventually } from "./until.ts";

const run = promisify(execFile);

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
	for (const entry of ["server.ts", "worker.ts", "supervisor.ts"]) await entryImporting(root, entry, "x", "x.js");
	const node = (entry: string) => ({ entry: join(root, "app", entry), execArgv: [] });
	return {
		root,
		checkout: { root, server: node("server.ts"), worker: node("worker.ts"), supervisor: node("supervisor.ts") },
	};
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

	it("refuses a base that imports a built file no build made yet, with Node's error", async (t) => {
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

	it("refuses packages installed that the lockfile no longer names", async (t) => {
		const { checkout, root } = await checkoutOf(t);
		const { "": _root, "node_modules/@t/native-other": _other, ...installed } = LOCKED;
		const more = { ...installed, "node_modules/left-pad": { version: "1.3.0" } };
		await writeFile(join(root, "node_modules", ".package-lock.json"), JSON.stringify({ packages: more }));
		assert.deepEqual(
			await problemsOf(checkout),
			[
				`the installed packages differ from package-lock.json (left-pad): run \`npm ci --ignore-scripts\` in ${root}`,
			],
			"more installed than locked refused",
		);
	});

	it("refuses a checkout with nothing installed", async (t) => {
		const { checkout, root } = await checkoutOf(t);
		await rm(join(root, "node_modules", ".package-lock.json"));
		assert.deepEqual(await problemsOf(checkout), [
			`nothing installed in ${root} (no node_modules/.package-lock.json): run \`npm ci --ignore-scripts\` in ${root}`,
		]);
	});

	it("refuses a supervisor that does not load for `p4 restart`, which starts a new one; not for the server's restart", async (t) => {
		const { checkout } = await checkoutOf(t);
		await writeFile(checkout.supervisor.entry, "export const ;\n");
		assert.deepEqual(await problemsOf(checkout), [], "the running supervisor stays: not checked");
		const problems = await commandStartCheck(checkout, context);
		assert.match(
			problems.kind === "unbuilt" ? problems.problems.join("\n") : "ready",
			/^the supervisor's code does not load \(\S+supervisor\.ts exited with 1\): SyntaxError/,
			"the new supervisor's load refused",
		);
	});

	// Astra, review round 1 (A2): an entry rewritten after its load answered, before the check's end, was `ready`.
	it("refuses a checkout whose files were written while it ran, saying to try again", async (t) => {
		const { checkout, root } = await checkoutOf(t);
		const loaded = join(root, "loaded");
		const go = join(root, "go");
		await writeFile(
			checkout.server.entry,
			`import { writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(loaded)}, "ok");\n`,
		);
		// The workers' load waits for the case: the check runs on while the server's entry changes.
		await writeFile(
			checkout.worker.entry,
			`import { existsSync } from "node:fs";\nwhile (!existsSync(${JSON.stringify(go)})) await new Promise((r) => setTimeout(r, 10));\n`,
		);
		const checked = startCheck(checkout, context);
		await eventually(
			() => readFile(loaded, "utf8").catch(() => ""),
			(text) => text === "ok",
		);
		await writeFile(checkout.server.entry, 'throw new Error("a newer checkout");\n');
		await writeFile(go, "");
		const result = await checked;
		await assert.rejects(run(process.execPath, [checkout.server.entry, "--version"]), /a newer checkout/);
		assert.match(
			result.kind === "unbuilt" ? result.problems.join("\n") : "ready",
			/^files changed while the check ran \(\S*app\/server\.ts\): try again once they are written$/m,
			"a file written while the check ran refused",
		);
	});

	it("ends with its caller", async (t) => {
		const { checkout } = await checkoutOf(t);
		const gone = new AbortController();
		gone.abort(new Error("the caller left"));
		await assert.rejects(startCheck(checkout, withAbortSignal(gone.signal, context)), /the caller left/);
	});

	// Astra, review round 1 (A3): a caller gone or the deadline passed after every child answered still answered ready.
	for (const cause of ["the caller leaves", "the deadline passes"] as const) {
		it(`never answers ready when ${cause} during its last reads`, async (t) => {
			const { checkout, root } = await checkoutOf(t);
			const gone = new AbortController();
			const armed = deadlines(t);
			const stat = fs.stat;
			let fired = false;
			// The built file's stat, the last read of the check: every child answered by then.
			t.mock.method(fs, "stat", (path: string, ...rest: []) => {
				if (!fired && path === join(root, "packages", "lib", "dist", "x.js")) {
					fired = true;
					if (cause === "the caller leaves") gone.abort(new Error("the caller left"));
					else armed[0]!.pass();
				}
				return stat(path, ...rest);
			});
			syncBuiltinESMExports();
			t.after(() => {
				t.mock.restoreAll();
				syncBuiltinESMExports();
			});
			const checked = startCheck(checkout, withAbortSignal(gone.signal, context));
			if (cause === "the caller leaves")
				await assert.rejects(checked, /the caller left/, "rejected with its reason");
			else
				assert.deepEqual(
					await checked,
					{
						kind: "unbuilt",
						problems: [`could not check that the checkout at ${root} starts: took longer than 180 s`],
					},
					"not ready past the deadline",
				);
			assert.ok(fired, "the last read was reached");
		});
	}

	// Astra, review round 1 (A4): a load that traps `SIGTERM` outlived its caller.
	it("kills a load when its caller leaves, also one that traps SIGTERM", async (t) => {
		const { checkout, root } = await checkoutOf(t);
		const pidFile = join(root, "pid");
		await writeFile(
			checkout.server.entry,
			`import { writeFileSync } from "node:fs";\nprocess.on("SIGTERM", () => {});\nwriteFileSync(${JSON.stringify(pidFile)}, String(process.pid));\nsetInterval(() => {}, 10_000);\n`,
		);
		const gone = new AbortController();
		const checked = startCheck(checkout, withAbortSignal(gone.signal, context));
		const pid = Number(
			await eventually(
				() => readFile(pidFile, "utf8").catch(() => ""),
				(text) => Number(text) > 0,
			),
		);
		t.after(() => {
			try {
				process.kill(pid, "SIGKILL");
			} catch {}
		});
		gone.abort(new Error("the caller left"));
		await assert.rejects(checked, /the caller left/);
		await eventually(
			() => {
				try {
					process.kill(pid, 0);
					return "the load still runs";
				} catch {
					return "gone";
				}
			},
			(state) => state === "gone",
		);
	});
});

describe("this install's start check", () => {
	it("is ready on this checkout, built: its command, worker and supervisor load", async () => {
		assert.ok(CHECKOUT !== undefined, "a checkout");
		assert.deepEqual(await commandStartCheck(CHECKOUT, context), { kind: "ready" });
	});

	it("is ready for a release, never checked", async () => {
		assert.deepEqual(await problemsOf(undefined), []);
	});
});
