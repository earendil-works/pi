// A paused store's outbox (`pause.ts`): while uploads are stopped, every pending commit is dropped at once 30 days
// after they stopped (a restart keeps the time), not before; checked as the store commits, the 30 days then starting
// over; never while uploads run (retrying offline included); a check due as uploads resume lands before the resume (one
// change at a time); when uploads stopped is recorded once and forgotten when they resume. The clock is mocked (`Date`
// only).

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, mock } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { NodeExecutionEnv } from "@earendil-works/pi-roam/v1/server";
import { storeWithWriter } from "../../../test/store-with-writer.ts";
import { MAX_PAUSE_MS, PausedOutbox } from "../pause.ts";

/** Runs `test` with a store with its outbox on, its paused outbox, and the store's directory, the clock mocked. */
async function withPause(
	test: (world: Awaited<ReturnType<typeof storeWithWriter>> & { pause: PausedOutbox; dir: string }) => Promise<void>,
): Promise<void> {
	const dir = await mkdtemp(join(tmpdir(), "pi-roam-backup-pause-"));
	const opened = await storeWithWriter();
	mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
	try {
		await test({ ...opened, pause: new PausedOutbox(opened.store, new NodeExecutionEnv({ cwd: dir }), dir), dir });
	} finally {
		mock.timers.reset();
		await opened.close();
		await rm(dir, { recursive: true, force: true });
	}
}

/** Commits `count` rows from `from`, telling `pause` of each as the commit listener does. */
async function commits(world: { add(n: number): Promise<number>; pause: PausedOutbox }, from: number, count: number) {
	for (let n = from; n < from + count; n++) {
		await world.add(n);
		world.pause.committed(context);
	}
}

/** Whether every commit the store made is dropped from its outbox. */
function dropped(world: Awaited<ReturnType<typeof storeWithWriter>>): boolean {
	return world.store.outbox!.floor === world.store.lastSeq;
}

describe("a paused store's outbox", () => {
	it("is dropped once uploads stopped 30 days ago, however few its commits, a restart keeping the time", async () => {
		for (const [days, gone] of [
			[29, false],
			[30, true],
		] as const) {
			await withPause(async (world) => {
				await commits(world, 0, 5);
				// Uploads stopped `days` ago, before this start.
				await mkdir(join(world.dir, "backup"), { recursive: true });
				const since = Date.now() - days * (MAX_PAUSE_MS / 30);
				await writeFile(join(world.dir, "backup", "paused.json"), JSON.stringify({ since }));
				await world.pause.paused(context);
				assert.equal(dropped(world), gone, `${days} days`);
			});
		}
	});

	it("is checked as the store commits: past 30 days the next commit drops them, the 30 days start over", async () => {
		await withPause(async (world) => {
			await world.pause.paused(context);
			await commits(world, 0, 5);
			mock.timers.tick(MAX_PAUSE_MS - 1);
			await commits(world, 5, 1);
			assert.equal(dropped(world), false);
			mock.timers.tick(1);
			await commits(world, 6, 1);
			// The commit queued the check; it drops, then writes the new time: both done once the queue settled.
			await world.pause.settled();
			assert.equal(dropped(world), true);
			// The 30 days start over: a commit right after stays.
			const restarted = JSON.parse(await readFile(join(world.dir, "backup", "paused.json"), "utf8")).since;
			assert.equal(restarted, Date.now());
			await commits(world, 7, 1);
			assert.equal(dropped(world), false);
		});
	});

	it("keeps every pending commit while uploads run, also when they only retry", async () => {
		await withPause(async (world) => {
			await world.pause.paused(context);
			await world.pause.resumed(context);
			await commits(world, 0, 3);
			mock.timers.tick(2 * MAX_PAUSE_MS);
			await commits(world, 3, 1);
			await world.pause.check(context);
			assert.equal(dropped(world), false);
		});
	});

	it("runs a check due as uploads resume before the resume: no pause is marked again on a running store", async () => {
		// Reviewers' reproduction (Astra, ERNDL-1269, 2026-12-03): a commit's check, its new time still being written,
		// landed after the resume: `paused.json` came back and a running store's commits were due for a drop a month on.
		const dir = await mkdtemp(join(tmpdir(), "pi-roam-backup-pause-race-"));
		const opened = await storeWithWriter();
		const files = new NodeExecutionEnv({ cwd: dir });
		const writing = Promise.withResolvers<void>();
		const gate = Promise.withResolvers<void>();
		let held = false;
		// The pause file's next write held until the test lets it go (a slow disk); every other call as it is.
		const slow = new Proxy(files, {
			get: (target, key) =>
				key === "writeFile"
					? async (...args: Parameters<typeof files.writeFile>) => {
							if (held) {
								writing.resolve();
								await gate.promise;
							}
							return target.writeFile(...args);
						}
					: Reflect.get(target, key, target),
		});
		mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
		try {
			const pause = new PausedOutbox(opened.store, slow, dir);
			await pause.paused(context);
			mock.timers.tick(MAX_PAUSE_MS);
			await opened.add(1);
			held = true;
			pause.committed(context);
			await writing.promise;
			const resumed = pause.resumed(context);
			gate.resolve();
			await resumed;
			await pause.settled();
			assert.equal(existsSync(join(dir, "backup", "paused.json")), false);
			// Resumed: a month on, commits are kept.
			mock.timers.tick(2 * MAX_PAUSE_MS);
			await opened.add(2);
			pause.committed(context);
			await pause.settled();
			assert.notEqual(opened.store.outbox!.floor, opened.store.lastSeq);
		} finally {
			gate.resolve();
			mock.timers.reset();
			await opened.close();
			await rm(dir, { recursive: true, force: true });
		}
	});

	it("records when uploads stopped once, and forgets it when they resume", async () => {
		await withPause(async (world) => {
			const file = join(world.dir, "backup", "paused.json");
			await world.pause.paused(context);
			const first = JSON.parse(await readFile(file, "utf8")).since;
			mock.timers.tick(1_000);
			await world.pause.paused(context);
			assert.equal(JSON.parse(await readFile(file, "utf8")).since, first);
			await world.pause.resumed(context);
			assert.equal(existsSync(file), false);
		});
	});
});
