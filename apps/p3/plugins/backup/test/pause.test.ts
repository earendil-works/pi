// A paused store's outbox (`pause.ts`): while uploads are stopped, every pending commit is dropped at once 30 days after
// they stopped (a restart keeps the time), not before; checked as the store commits, the 30 days then starting over;
// never while uploads run (retrying offline included); when uploads stopped is recorded once and forgotten when they
// resume. The clock is mocked (`Date` only).

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, mock } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p3/v1";
import { NodeExecutionEnv } from "@earendil-works/p3/v1/server";
import { eventually } from "../../../test/until.ts";
import { MAX_PAUSE_MS, PausedOutbox } from "../pause.ts";
import { storeWithWriter } from "./store-with-writer.ts";

/** Runs `test` with a store with its outbox on, its paused outbox, and the store's directory, the clock mocked. */
async function withPause(
	test: (world: Awaited<ReturnType<typeof storeWithWriter>> & { pause: PausedOutbox; dir: string }) => Promise<void>,
): Promise<void> {
	const dir = await mkdtemp(join(tmpdir(), "p3-backup-pause-"));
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

	it("is checked as the store commits: past 30 days the next commit drops them, and the 30 days start over", async () => {
		await withPause(async (world) => {
			await world.pause.paused(context);
			await commits(world, 0, 5);
			mock.timers.tick(MAX_PAUSE_MS - 1);
			await commits(world, 5, 1);
			assert.equal(dropped(world), false);
			mock.timers.tick(1);
			await commits(world, 6, 1);
			await eventually(
				() => dropped(world),
				(gone) => gone,
			);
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
