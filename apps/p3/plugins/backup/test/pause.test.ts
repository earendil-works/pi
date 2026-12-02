// A paused store's outbox (`pause.ts`): while uploads are stopped, every pending commit is dropped at once when 2,500
// are pending (checked every 1,000 commits) or 7 days passed since uploads stopped; never while uploads run (retrying
// offline included).

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p3/v1";
import { NodeExecutionEnv } from "@earendil-works/p3/v1/server";
import { eventually } from "../../../test/until.ts";
import { MAX_PAUSE_MS, MAX_PENDING, PausedOutbox } from "../pause.ts";
import { storeWithWriter } from "./store-with-writer.ts";

/** Runs `test` with a store with its outbox on, its paused outbox, and the worker's directory. */
async function withPause(
	test: (world: Awaited<ReturnType<typeof storeWithWriter>> & { pause: PausedOutbox; dir: string }) => Promise<void>,
): Promise<void> {
	const dir = await mkdtemp(join(tmpdir(), "p3-backup-pause-"));
	const opened = await storeWithWriter();
	try {
		await test({ ...opened, pause: new PausedOutbox(opened.store, new NodeExecutionEnv({ cwd: dir }), dir), dir });
	} finally {
		await opened.close();
		await rm(dir, { recursive: true, force: true });
	}
}

/** Commits `count` rows, telling `pause` of each as the worker's commit listener does. */
async function commits(world: { add(n: number): Promise<number>; pause: PausedOutbox }, from: number, count: number) {
	for (let n = from; n < from + count; n++) {
		await world.add(n);
		world.pause.committed(context);
	}
}

describe("a paused store's outbox", () => {
	it("drops every pending commit once 2,500 are pending, at a check every 1,000 commits", async () => {
		await withPause(async (world) => {
			await world.pause.paused(context);
			const outbox = world.store.outbox!;
			await commits(world, 0, MAX_PENDING - 1);
			// Checked at 1,000 and 2,000: under the cap, kept.
			assert.equal(world.store.lastSeq - outbox.floor >= MAX_PENDING - 1, true);
			await commits(world, MAX_PENDING, 1_000);
			// Checked at 3,000: over the cap, all dropped at once.
			await eventually(
				() => outbox.floor,
				(floor) => floor === world.store.lastSeq,
			);
		});
	});

	it("keeps every pending commit while uploads run, also when they only retry", async () => {
		await withPause(async (world) => {
			await world.pause.paused(context);
			await world.pause.resumed(context);
			const outbox = world.store.outbox!;
			const floor = outbox.floor;
			await commits(world, 0, 3_000);
			await world.pause.check(context);
			assert.equal(outbox.floor, floor);
		});
	});

	it("drops them once uploads stopped 7 days ago, however few; not after 6", async () => {
		for (const [days, dropped] of [
			[6, false],
			[8, true],
		] as const) {
			await withPause(async (world) => {
				await commits(world, 0, 5);
				// Uploads stopped `days` ago, before this worker started.
				await mkdir(join(world.dir, "backup"), { recursive: true });
				const since = Date.now() - days * (MAX_PAUSE_MS / 7);
				await writeFile(join(world.dir, "backup", "paused.json"), JSON.stringify({ since }));
				const floor = world.store.outbox!.floor;
				await world.pause.paused(context);
				assert.equal(world.store.outbox!.floor === world.store.lastSeq, dropped, `${days} days`);
				if (!dropped) assert.equal(world.store.outbox!.floor, floor);
			});
		}
	});

	it("records when uploads stopped once, and forgets it when they resume", async () => {
		await withPause(async (world) => {
			const file = join(world.dir, "backup", "paused.json");
			await world.pause.paused(context);
			assert.ok(existsSync(file));
			await world.pause.resumed(context);
			assert.equal(existsSync(file), false);
		});
	});
});
