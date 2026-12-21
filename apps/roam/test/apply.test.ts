// An apply after an edit of Pi Roam's own code: each case launches the copy (`copied.ts`) as a fresh `pi-roam server`
// for its first apply. It edits the copy as an owner editing Pi Roam does and asks the server to apply over its data
// directory's socket. Only the held worker case needs the probe (`probe.start`). A base file's edit answers "restart
// needed" with the file (the workers' base, the page's, the server's own code with its start script; a file `/v1`
// shares named once), nothing is restarted (the held worker keeps its pid), and a file removed counts as gone; a broken
// server file is "base not compared" with its error until it is fixed; a plugin's edit applies live with no restart; a
// restart takes the edit, after which it is no longer named. A page-base edit before the first apply is no change while
// no page request built the page's base (that apply builds it from the edit), and a change once a page was served. The
// answer's lines are what `pi-roam apply` prints.
// roam-test: heavy (launches a copy of Pi Roam or applies with builds: a few at once, scripts/test-plan.ts)

import assert from "node:assert/strict";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import type { ApplyAnswer } from "@earendil-works/pi-roam/v1/server";
import { inOneDirectory } from "../src/files.ts";
import { askServer, type ServerStatus } from "../src/local-socket.ts";
import { type CopiedApp, copyApp } from "./copied.ts";
import { homeEnv, type Launched, launch, PROBE, REQUIRED_BUILT_INS } from "./support.ts";
import { warmWorkers } from "./worker-cache.ts";

/**
 * Each launch builds the real page and scans both Node bases. With all plugins, 4-8 s alone and up to 117 s in
 * the gates; a smaller plugin set still pays for all three builds. A hang still fails it.
 */
const BUILDS = { timeout: 600_000 };

/** How long a socket ask waits: as long as the case may (past its time an ask answers `silent`). */
const ASK_MS = BUILDS.timeout;

let copy: CopiedApp;

before(async () => {
	copy = await copyApp();
});

after(async () => {
	await copy.remove();
});

/** Session counter: each case's data directory its own. */
let cases = 0;

/**
 * Narrow the copy's plugin list, leaving all contracts available. Control serves `apply`; `probe.start` also
 * makes a session and holds its worker, where sessions contributes to mentions and the harness.
 */
async function launched(t: { after(fn: () => Promise<void>): void }, probe?: "probe.start"): Promise<Launched> {
	// The plugins Pi can't run without, and those the probe's session needs.
	const plugins = probe ? [...REQUIRED_BUILT_INS, "sessions", "harness", "mentions"] : [...REQUIRED_BUILT_INS];
	await writeFile(file("plugins/package.json"), JSON.stringify({ type: "module", chord: { plugins } }));
	const dataDir = join(tmpdir(), `pi-roam-apply-${process.pid}-${++cases}`);
	if (probe) {
		await mkdir(join(dataDir, "plugins"), { recursive: true, mode: 0o700 });
		await cp(PROBE, join(dataDir, "plugins", "probe"), { recursive: true });
		await warmWorkers(inOneDirectory(dataDir).cache);
	}
	const server = await launch(copy.command, dataDir, await homeEnv(t));
	t.after(async () => {
		await server.stop();
		await rm(dataDir, { recursive: true, force: true });
	});
	return server;
}

/** The server's answer to the command `apply`, as `pi-roam apply` gets it. */
async function apply(server: Launched): Promise<ApplyAnswer> {
	const reply = await askServer(server.dataDir, { kind: "command", name: "apply" }, ASK_MS);
	assert.ok(reply.kind === "answered" && reply.answer.kind === "answer", JSON.stringify(reply));
	// The control plugin's answer to `apply`, from the copy's server.
	return reply.answer.value as ApplyAnswer;
}

/** The pids of the server's session workers (`pi-roam status`). */
async function workers(server: Launched): Promise<readonly number[]> {
	const reply = await askServer(server.dataDir, { kind: "status" }, ASK_MS);
	assert.ok(reply.kind === "answered", JSON.stringify(reply));
	return (reply.answer as ServerStatus).workers;
}

/** Serves the page's base as a page load does (`GET /_chord/web/base`, public): it builds the base unless built. */
async function pageServed(server: Launched): Promise<void> {
	const response = await fetch(`http://127.0.0.1:${server.port}/_chord/web/base`);
	assert.equal(response.status, 200);
	await response.text();
}

/** A file of the copy, by its path in `apps/roam`. */
function file(path: string): string {
	return join(copy.app, path);
}

/** The copy's files a case changed, with what they held before: restored after it. */
const originals = new Map<string, string>();

/**
 * Writes the copy's file `path` as it was before the case with `text` appended (an edit that changes its bytes);
 * restored after the case.
 */
async function edit(t: { after(fn: () => Promise<void>): void }, path: string, text = "\n// edited\n"): Promise<void> {
	if (!originals.has(path)) {
		originals.set(path, await readFile(file(path), "utf8"));
		t.after(async () => {
			await writeFile(file(path), originals.get(path) ?? "");
			originals.delete(path);
		});
	}
	await writeFile(file(path), (originals.get(path) ?? "") + text);
}

describe("an apply after an edit of Pi Roam's own code", () => {
	it("names a workers' base file and restarts nothing: the held worker keeps its pid", BUILDS, async (t) => {
		const server = await launched(t, "probe.start");
		const started = await askServer(server.dataDir, { kind: "command", name: "probe.start" }, ASK_MS);
		assert.ok(started.kind === "answered" && started.answer.kind === "answer", JSON.stringify(started));
		const pids = await workers(server);
		assert.equal(pids.length, 1);
		await edit(t, "src/worker.ts");
		const answer = await apply(server);
		assert.deepEqual(answer.restartNeeded, [file("src/worker.ts")]);
		assert.deepEqual(answer.comparison, { kind: "compared" });
		assert.ok(
			answer.lines.includes(
				`restart needed: ${file("src/worker.ts")} (pi-roam restart applies it once the checkout is installed and built)`,
			),
			answer.lines.join("\n"),
		);
		assert.deepEqual(await workers(server), pids, "the worker was not restarted");
	});

	it(
		"names the server's own code edited before the first apply, its start script too, and the page's base after it",
		BUILDS,
		async (t) => {
			const server = await launched(t);
			await edit(t, "src/bin.ts");
			await edit(t, "src/server.ts");
			assert.deepEqual((await apply(server)).restartNeeded, [file("src/bin.ts"), file("src/server.ts")]);
			// The page's base was built at that apply, from the files as they were then: an edit of its code after it is a
			// change (a comment alone would not be, nor a statement esbuild drops: its code is the base's).
			await edit(t, "src/web/page.tsx", '\nconsole.debug("edited");\n');
			assert.deepEqual((await apply(server)).restartNeeded, [
				file("src/bin.ts"),
				file("src/server.ts"),
				file("src/web/page.tsx"),
			]);
		},
	);

	// Review round 6 (all four): the first apply takes the page's base from the surface, built once and shared, so the
	// build a page request made is the one recorded, with the hashes of the bytes it read; it is not made again.
	describe("a page-base edit before the first apply", () => {
		for (const path of ["src/web/page.tsx", "src/api/v1/web.ts"])
			it(`needs a restart once a page was served: ${path}`, BUILDS, async (t) => {
				const server = await launched(t);
				await pageServed(server);
				await edit(t, path);
				const answer = await apply(server);
				assert.deepEqual(answer.restartNeeded, [file(path)]);
				assert.deepEqual(answer.comparison, { kind: "compared" });
			});

		it("is no change while no page was served: that apply builds the page's base from it", BUILDS, async (t) => {
			const server = await launched(t);
			await edit(t, "src/web/page.tsx");
			assert.deepEqual((await apply(server)).restartNeeded, []);
		});

		it("is no change when a page was served after it: the page runs the edit", BUILDS, async (t) => {
			const server = await launched(t);
			await edit(t, "src/web/page.tsx");
			await pageServed(server);
			assert.deepEqual((await apply(server)).restartNeeded, []);
		});
	});

	it("names a file every base shares once", BUILDS, async (t) => {
		const server = await launched(t);
		await edit(t, "src/api/v1/index.ts");
		assert.deepEqual((await apply(server)).restartNeeded, [file("src/api/v1/index.ts")]);
	});

	it("names a base file removed as gone", BUILDS, async (t) => {
		const server = await launched(t);
		const before = await readFile(file("src/minimum-node.ts"), "utf8");
		t.after(() => writeFile(file("src/minimum-node.ts"), before));
		await rm(file("src/minimum-node.ts"));
		assert.deepEqual((await apply(server)).restartNeeded, [file("src/minimum-node.ts")]);
	});

	it(
		"does not compare the server's code while a file of it does not parse, and names it once it does",
		BUILDS,
		async (t) => {
			const server = await launched(t);
			await edit(t, "src/server.ts", "\nexport const broken = ;\n");
			const broken = await apply(server);
			assert.equal(broken.comparison.kind, "not_compared");
			assert.deepEqual(
				broken.comparison.kind === "not_compared" ? broken.comparison.failed.map(({ base }) => base) : [],
				["server"],
			);
			assert.ok(
				broken.lines.some((line) => line.startsWith("base not compared: server: ")),
				broken.lines.join("\n"),
			);
			await edit(t, "src/server.ts");
			const fixed = await apply(server);
			assert.deepEqual(fixed.comparison, { kind: "compared" });
			assert.ok(fixed.restartNeeded.includes(file("src/server.ts")), fixed.restartNeeded.join("\n"));
		},
	);

	it("applies a plugin's edit live, with no restart needed", BUILDS, async (t) => {
		const server = await launched(t);
		assert.deepEqual((await apply(server)).restartNeeded, []);
		await edit(t, "plugins/control/answer.ts");
		const answer = await apply(server);
		assert.deepEqual(answer.restartNeeded, []);
		assert.equal(answer.stopped, null);
		assert.ok(answer.lines.includes("server  server  reloaded"), answer.lines.join("\n"));
	});

	it("no longer names an edit once a restart took it", BUILDS, async (t) => {
		const first = await launched(t);
		await edit(t, "src/api/v1/worker.ts");
		assert.deepEqual((await apply(first)).restartNeeded, [file("src/api/v1/worker.ts")]);
		await first.stop();
		const again = await launch(copy.command, first.dataDir, first.env);
		try {
			assert.deepEqual((await apply(again)).restartNeeded, []);
		} finally {
			// Finish writing the apply record before the first launch's teardown removes the data directory.
			await again.stop();
		}
	});
});
