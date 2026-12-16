// Tests of `startServer`'s base code (slice 13 §4): the server's own code compared from its entry, its start script and
// what they import, with no `base` given; the scan that reads it (after the start, killed at the close, a failed scan
// reported, a file edited before it read it or stamped in the future told by its bytes); and the base marks (a worker
// base's inputs among them).

import { execFileSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { mkdir, readFile, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../../src/context/index.ts";
import { PluginWatcher } from "../../../src/node/plugins/watcher.ts";
import { waitFor } from "../../wait-for.ts";
import { settleFileEvents } from "../plugins/support.ts";
import { Project, runStart, tempDir, testApp } from "./support.ts";

describe("base code", () => {
	it("compares the server's own code from its entry, the start script and what it imports, with no `base` given", async () => {
		const dir = await tempDir();
		await writeFile(join(dir, "helper.ts"), 'export const label = "v1";\n');
		// The server marks `base` for an edit of a module the start script imports, and clears at the revert.
		const helper = JSON.stringify(join(dir, "helper.ts"));
		const stdout = await runStart(
			dir,
			['import { label } from "./helper.ts";'],
			[
				"await started.baseWatched;",
				"await settle();",
				"console.log(label, named());",
				`await writeFile(${helper}, 'export const label = "v2";\\n');`,
				'await until("helper.ts");',
				`await writeFile(${helper}, 'export const label = "v1";\\n');`,
				'await until("none");',
				'console.log("marked and cleared");',
			],
		);
		expect(stdout).toEqual(["v1 none", "marked and cleared"]);
	});

	it("starts with an entry whose inactive optional import is missing: the import is left out, the rest compared", async () => {
		const dir = await tempDir();
		await writeFile(join(dir, "helper.ts"), 'export const label = "v1";\n');
		const stdout = await runStart(
			dir,
			[
				'import { label } from "./helper.ts";',
				'if (process.env.CHORD_TEST_OPTIONAL === "yes") await import("./optional-feature-not-installed.mjs");',
				'if (process.env.CHORD_TEST_OPTIONAL === "yes") await import("optional-package-not-installed");',
			],
			[
				"await started.baseWatched;",
				"await settle();",
				'console.log("started", label, errors.length);',
				`await writeFile(${JSON.stringify(join(dir, "helper.ts"))}, 'export const label = "v2";\\n');`,
				'await until("helper.ts");',
				'console.log("marked");',
			],
		);
		expect(stdout).toEqual(["started v1 0", "marked"]);
	});

	it("starts when the scan of its entry fails (a lazy import of a file it cannot parse): reported, not compared", async () => {
		const dir = await tempDir();
		await writeFile(join(dir, "broken.mjs"), "export const = ;\n");
		const stdout = await runStart(
			dir,
			['if (process.env.CHORD_TEST_NEVER === "yes") await import("./broken.mjs");'],
			[
				'console.log("started", errors.length);',
				"await started.baseWatched;",
				'console.log("scanned", errors.map(({ kind }) => kind).join(" "));',
			],
		);
		expect(stdout).toEqual(["started 0", "scanned server_scan"]);
	});

	it.skipIf(process.platform !== "linux")(
		"answers before the scan of its own code finished: the scan runs after the start",
		async () => {
			const dir = await tempDir();
			// A file only the scan reads (Node never runs the import): a pipe, so the scan waits until it is written.
			execFileSync("mkfifo", [join(dir, "held.mjs")]);
			const stdout = await runStart(
				dir,
				['if (process.env.CHORD_TEST_NEVER === "yes") await import("./held.mjs");'],
				[
					'const owner = await fetch(new URL(started.ownerLink()).origin + "/_chord/owner");',
					'console.log("answered", owner.status);',
					// The pipe is fed from now on: each read of it (the scan's, the watcher's first comparison) gets the file.
					`let feeding = true; void (async () => { while (feeding) { try { const fd = openSync(${JSON.stringify(join(dir, "held.mjs"))}, constants.O_WRONLY | constants.O_NONBLOCK); writeSync(fd, "export {};"); closeSync(fd); } catch {} await new Promise((resolve) => setTimeout(resolve, 10)); } })();`,
					"await started.baseWatched;",
					"feeding = false;",
					'console.log("scanned");',
				],
			);
			expect(stdout).toEqual(["answered 200", "scanned"]);
		},
	);

	it.skipIf(process.platform !== "linux")(
		"closes without waiting for a scan of its own code stalled on a read: the scan's child is killed (ERNDL-1243 round 2, must 3)",
		async () => {
			const dir = await tempDir();
			execFileSync("mkfifo", [join(dir, "held.mjs")]);
			const stdout = await runStart(
				dir,
				['if (process.env.CHORD_TEST_NEVER === "yes") await import("./held.mjs");'],
				[
					// Once the scan reads the pipe (a non-blocking open for writing succeeds; kept open, it ends nothing yet).
					`let fd = -1; for (;;) { try { fd = openSync(${JSON.stringify(join(dir, "held.mjs"))}, constants.O_WRONLY | constants.O_NONBLOCK); break; } catch { await new Promise((resolve) => setTimeout(resolve, 10)); } }`,
					"const origin = new URL(started.ownerLink()).origin;",
					"const at = performance.now();",
					"await started.close(context);",
					'console.log("closed", performance.now() - at < 2000);',
					// Closed: HTTP answers no more while the scan is still stalled.
					'console.log("http", await fetch(origin + "/_chord/owner").then(() => "answered", () => "refused"));',
					// The scan's child is killed: no other process holds the pipe open (its read would wait while this
					// process holds the writing end), looked up in /proc without touching the pipe.
					`const holders = () => readdirSync("/proc").filter((pid) => /^\\d+$/.test(pid) && Number(pid) !== process.pid).some((pid) => { try { return readdirSync("/proc/" + pid + "/fd").some((each) => { try { return readlinkSync("/proc/" + pid + "/fd/" + each) === ${JSON.stringify(join(dir, "held.mjs"))}; } catch { return false; } }); } catch { return false; } });`,
					"for (let tries = 0; tries < 500 && holders(); tries++) await new Promise((resolve) => setTimeout(resolve, 10));",
					'console.log("reader", holders() ? "left" : "gone");',
					"closeSync(fd);",
					"await started.baseWatched;",
					'console.log("errors", errors.length, "base", named());',
				],
			);
			expect(stdout).toEqual(["closed true", "http refused", "reader gone", "errors 0 base none"]);
		},
	);

	it("marks a file of its own code edited right after the start, before the scan read it (Node loaded the old)", async () => {
		const dir = await tempDir();
		await writeFile(join(dir, "helper.ts"), 'export const label = "v1";\n');
		const stdout = await runStart(
			dir,
			['import { label } from "./helper.ts";'],
			[
				`await writeFile(${JSON.stringify(join(dir, "helper.ts"))}, 'export const label = "v2";\\n');`,
				"await started.baseWatched;",
				"console.log(label, named());",
			],
		);
		expect(stdout).toEqual(["v1 helper.ts"]);
	});

	it("does not mark a file of its own code stamped in the future: compared by its bytes (Astra)", async () => {
		const dir = await tempDir();
		await writeFile(join(dir, "helper.ts"), 'export const label = "v1";\n');
		const tomorrow = new Date(Date.now() + 24 * 60 * 60_000);
		await utimes(join(dir, "helper.ts"), tomorrow, tomorrow);
		const stdout = await runStart(
			dir,
			['import { label } from "./helper.ts";'],
			["await started.baseWatched;", "console.log(label, named());"],
		);
		expect(stdout).toEqual(["v1 none"]);
	});

	it("settles baseWatched only once the base bundles' records were compared (an edit right after the start)", async () => {
		const dir = await tempDir();
		await writeFile(join(dir, "worker.ts"), 'export const label = "v1";\n');
		const worker = { kind: Project, entry: join(dir, "worker.ts"), start: () => null, authorize: () => true };
		// Edit after the build but before its first comparison, not after baseWatched may already have settled.
		const recordBase = PluginWatcher.prototype.recordBase;
		let edits = 0;
		const recording = vi.spyOn(PluginWatcher.prototype, "recordBase").mockImplementation(async function (
			this: PluginWatcher,
			inputs,
		) {
			if (inputs.has(worker.entry)) {
				edits++;
				await writeFile(worker.entry, 'export const label = "v2";\n');
			}
			return recordBase.call(this, inputs);
		});
		try {
			const { app } = await testApp({ workers: [worker] });
			try {
				await app.baseWatched;
				expect(edits).toBe(1);
				expect(app.plugins.state.value.base).toEqual([realpathSync(worker.entry)]);
			} finally {
				await app.close(context);
			}
		} finally {
			recording.mockRestore();
		}
	});

	it("marks base for a change of `base`'s files and directories and of a file a worker kind's base was built from, not for a rewrite with the same bytes", async () => {
		const dir = await tempDir();
		await mkdir(join(dir, "api"));
		await writeFile(join(dir, "api", "v1.ts"), "export {};");
		await writeFile(join(dir, "start.ts"), "export {};");
		await writeFile(join(dir, "worker.ts"), 'import "./shared.ts";');
		await writeFile(join(dir, "shared.ts"), "export {};");
		const worker = { kind: Project, entry: join(dir, "worker.ts"), start: () => null, authorize: () => true };
		// The entry last: its change drops its import.
		const changes = [
			join(dir, "api", "v1.ts"),
			join(dir, "start.ts"),
			join(dir, "shared.ts"),
			join(dir, "worker.ts"),
		];
		for (const changed of changes) {
			const { app } = await testApp({ base: [join(dir, "api"), join(dir, "start.ts")], workers: [worker] });
			try {
				expect(app.plugins.state.value.base).toEqual([]);
				await writeFile(changed, await readFile(changed));
				await new Promise((resolve) => setTimeout(resolve, 200));
				expect(app.plugins.state.value.base).toEqual([]);
				await writeFile(changed, "export const changed = 1;");
				await settleFileEvents();
				await waitFor(() => expect(app.plugins.state.value.base).toEqual([realpathSync(changed)]));
			} finally {
				await app.close(context);
			}
		}
	});
});
