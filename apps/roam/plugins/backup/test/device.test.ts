// This Pi's device id (`device.ts`): made once in the data directory and kept; a missing file or one holding no id
// gets a new one; any other failure to read it fails, so a passing one never replaces a good id.

import assert from "node:assert/strict";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { deviceId } from "../device.ts";

/** Runs `test` on a data directory of its own. */
async function inDir(test: (dir: string) => Promise<void>): Promise<void> {
	const dir = await mkdtemp(join(tmpdir(), "pi-roam-backup-device-"));
	try {
		await test(dir);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}

describe("this Pi's device id", () => {
	it("is made once and kept; a file holding no id gets a new one", async () => {
		await inDir(async (dir) => {
			const first = await deviceId(dir, context);
			assert.equal(await deviceId(dir, context), first);
			// Torn by a power loss, edited by hand: neither is an id.
			for (const unreadable of ['{"device":', '{"device":""}']) {
				await writeFile(join(dir, "backup-device.json"), unreadable);
				const next = await deviceId(dir, context);
				assert.ok(next.length > 0 && next !== first);
				assert.equal(await deviceId(dir, context), next);
			}
		});
	});

	it("fails on any other failure to read it, and makes no new one", async () => {
		await inDir(async (dir) => {
			// Reviewers' finding (Fable, 2026-12-01): any failed read made a new id over a good one.
			const file = join(dir, "backup-device.json");
			await deviceId(dir, context);
			const good = await readFile(file, "utf8");
			await chmod(file, 0o000);
			try {
				await assert.rejects(deviceId(dir, context));
			} finally {
				await chmod(file, 0o600);
			}
			assert.equal(await readFile(file, "utf8"), good);
		});
	});
});
