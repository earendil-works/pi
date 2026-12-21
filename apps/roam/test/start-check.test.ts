// Whether a restart would start (`src/start-check.ts`), on a small checkout each case makes: a workspace package
// `@t/lib` built from `src/` to `dist/`, linked into `node_modules`, and three entries (the server's, the workers', the
// supervisor's) that import its built file. Built as its lockfile says, it is ready; a source written after its build
// (a checkout without `npm run build`), a built file missing (a base importing a `dist/` file only a build makes) or
// missing an export, a lockfile whose packages were not installed, more installed than it names, or nothing
// installed, each refuses with the problem and what to run; an optional package npm skips on this system does not. A
// supervisor that does not load refuses `pi-roam restart`'s check only (the server's restart keeps the running one). A file
// written or removed during the check refuses it; a caller gone or the deadline passed never answers ready, also when it
// happens after every child answered; a caller gone kills a load that traps `SIGTERM`. This checkout itself is ready,
// through its real command (`--version`), worker and supervisor entries, and a release is never checked.

import assert from "node:assert/strict";
import childProcess, { execFile } from "node:child_process";
import fs, { mkdir, readFile, rm, symlink, utimes, writeFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { promisify } from "node:util";
import { BACKGROUND_CONTEXT as context, withAbortSignal } from "@earendil-works/chord/context";
import { CHECKOUT } from "../src/install.ts";
import { type Checkout, commandStartCheck, startCheck } from "../src/start-check.ts";
import { alive, startOf, temporaryHome, written } from "./support.ts";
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
	const root = await temporaryHome("pi-roam-start-check-");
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

/** Runs `before` when the check stats the file at `path` (its last reads), then the real stat; for case `t`. */
function onStat(t: TestContext, path: string, before: () => Promise<unknown>): void {
	const stat = fs.stat;
	let first = true;
	t.mock.method(fs, "stat", async (at: string, ...rest: []) => {
		if (first && at === path) {
			first = false;
			await before();
		}
		return stat(at, ...rest);
	});
	syncBuiltinESMExports();
	t.after(() => {
		t.mock.restoreAll();
		syncBuiltinESMExports();
	});
}

/**
 * Let `entry`'s dry load finish first if it starts alongside its scan. Delay only the scan request, not the result:
 * Chord still resolves the imports on disk. A scan running alone proceeds on the next turn.
 */
function loadFirstIfConcurrent(t: TestContext, entry: string): void {
	const { fork, spawn } = childProcess;
	let loaded: Promise<void> | undefined;
	t.mock.method(childProcess, "spawn", (...args: Parameters<typeof spawn>) => {
		const child = spawn(...args);
		if (args[1].includes(entry)) loaded = new Promise((resolve) => child.once("close", () => resolve()));
		return child;
	});
	t.mock.method(childProcess, "fork", (...args: Parameters<typeof fork>) => {
		const child = fork(...args);
		const send = child.send.bind(child);
		t.mock.method(child, "send", (request: { kind: string; entry: string }) => {
			if (request.kind !== "scan" || request.entry !== entry) return send(request);
			setImmediate(async () => {
				await loaded;
				if (child.connected) send(request);
			});
			return true;
		});
		return child;
	});
	syncBuiltinESMExports();
	t.after(() => {
		t.mock.restoreAll();
		syncBuiltinESMExports();
	});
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

	it("refuses a supervisor that does not load for `pi-roam restart`, which starts a new one; not for the server's restart", async (t) => {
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
		await assert.rejects(
			run(process.execPath, [checkout.server.entry, "--version"], { timeout: 60_000 }),
			/a newer checkout/,
		);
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

	for (const cause of ["the caller leaves", "the deadline passes"] as const) {
		it(`ends at once, never ready, when ${cause} during its last read, still pending`, async (t) => {
			const { checkout, root } = await checkoutOf(t);
			const gone = new AbortController();
			const armed = deadlines(t);
			const reading = Promise.withResolvers<void>();
			const held = Promise.withResolvers<void>();
			// The built file's stat, the last read of the check, held until the case lets it go.
			onStat(t, join(root, "packages", "lib", "dist", "x.js"), async () => {
				reading.resolve();
				await held.promise;
			});
			const checked = startCheck(checkout, withAbortSignal(gone.signal, context)).then(
				(answer) => answer,
				(error: unknown) => (error instanceof Error ? error.message : String(error)),
			);
			await reading.promise;
			if (cause === "the caller leaves") gone.abort(new Error("the caller left"));
			else armed[0]!.pass();
			const answer = await Promise.race([checked, new Promise((resolve) => setImmediate(() => resolve("waiting")))]);
			held.resolve();
			await checked;
			const expected =
				cause === "the caller leaves"
					? "the caller left"
					: {
							kind: "unbuilt",
							problems: [`could not check that the checkout at ${root} starts: took longer than 180 s`],
						};
			assert.deepEqual(answer, expected, "ended at once, not ready");
		});
	}

	it("rejects a caller already gone, also for a release", async () => {
		const gone = AbortSignal.abort(new Error("the caller left"));
		await assert.rejects(
			startCheck(undefined, withAbortSignal(gone, context)),
			/the caller left/,
			"a cancelled release check rejected",
		);
		await assert.rejects(commandStartCheck(undefined, withAbortSignal(gone, context)), /the caller left/);
	});

	for (const specifier of ["../packages/lib/dist/x.js", "@t/lib/x.js"]) {
		it(`refuses a restart when ${specifier} disappears just after the dry load imports it`, async (t) => {
			const { checkout, root } = await checkoutOf(t);
			const dist = join(root, "packages", "lib", "dist", "x.js");
			// Only this entry imports the file: a second scan could have recorded it independently.
			await writeFile(checkout.worker.entry, "export {};\n");
			await writeFile(
				checkout.server.entry,
				`import "${specifier}";\nimport { unlinkSync } from "node:fs";\nunlinkSync(${JSON.stringify(dist)});\n`,
			);
			loadFirstIfConcurrent(t, checkout.server.entry);
			const problems = await problemsOf(checkout);
			await assert.rejects(
				run(process.execPath, [checkout.server.entry, "--version"], { timeout: 60_000 }),
				/ERR_MODULE_NOT_FOUND/,
			);
			assert.deepEqual(
				problems,
				[`files changed while the check ran (${dist}): try again once they are written`],
				"an import removed during the dry load refused",
			);
		});
	}

	for (const removed of [
		["packages", "lib", "dist", "x.js"],
		["package-lock.json"],
		["node_modules", ".package-lock.json"],
	]) {
		it(`refuses a checkout whose ${removed.at(-1)} was removed while it ran, saying to try again`, async (t) => {
			const { checkout, root } = await checkoutOf(t);
			onStat(t, join(root, "packages", "lib", "dist", "x.js"), () => rm(join(root, ...removed)));
			assert.deepEqual(
				await problemsOf(checkout),
				[`files changed while the check ran (${join(root, ...removed)}): try again once they are written`],
				"a file removed while the check ran refused",
			);
		});
	}

	for (const cause of ["its caller leaves", "a lockfile read fails"]) {
		it(`kills a load when ${cause}, also one that traps SIGTERM`, async (t) => {
			const { checkout, root } = await checkoutOf(t);
			const pidFile = join(root, "pid");
			await writeFile(
				checkout.server.entry,
				`import { writeFileSync } from "node:fs";
				process.on("SIGTERM", () => {});
				writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));
				setInterval(() => {}, 10_000);`,
			);
			// Withhold the malformed lockfile until the child installed its signal handler.
			const fail = Promise.withResolvers<string>();
			if (cause === "a lockfile read fails") {
				const read = fs.readFile;
				t.mock.method(fs, "readFile", (path: string, ...rest: [never]) =>
					path === join(root, "package-lock.json") ? fail.promise : read(path, ...rest),
				);
				syncBuiltinESMExports();
				t.after(() => {
					t.mock.restoreAll();
					syncBuiltinESMExports();
				});
			}
			const gone = new AbortController();
			const checked = startCheck(checkout, withAbortSignal(gone.signal, context));
			t.after(() => gone.abort());
			const pid = Number(
				await eventually(
					() => readFile(pidFile, "utf8").catch(() => ""),
					(text) => Number(text) > 0,
				),
			);
			const started = await startOf(pid);
			t.after(async () => {
				if (started !== undefined && (await startOf(pid)) === started) process.kill(pid, "SIGKILL");
			});
			if (cause === "its caller leaves") {
				gone.abort(new Error("the caller left"));
				await assert.rejects(checked, /the caller left/);
			} else {
				fail.resolve("{");
				assert.equal((await checked).kind, "unbuilt");
			}
			await eventually(
				() => (alive(pid) ? "the load still runs" : "gone"),
				(state) => state === "gone",
			);
		});
	}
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
