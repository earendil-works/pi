// The Harness's settings from settings.json (plugins/models/resources.ts `harnessSettings`): Durable reads them on every
// commit and document read, so they are one object per change of settings.json, made again when it changes.
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Resources } from "../../plugins/models/resources.ts";

test("the Harness's settings are one frozen object until settings.json changes, then the new values", async (t) => {
	const directory = await mkdtemp(join(tmpdir(), "p2-harness-settings-"));
	await writeFile(
		join(directory, "settings.json"),
		JSON.stringify({ compaction: { enabled: true, reserveTokens: 1000 }, steeringMode: "all" }),
	);
	const resources = new Resources({ directory, fake: true });
	t.after(async () => {
		await resources.close();
		await rm(directory, { recursive: true, force: true });
	});
	await resources.start();
	const first = resources.harnessSettings();
	// Read again (as Durable does on every document touch): the same object, nothing made or copied.
	assert.equal(resources.harnessSettings(), first);
	assert.deepEqual(first, { compaction: { enabled: true, reserveTokens: 1000 }, steeringMode: "all" });
	assert.equal(Object.isFrozen(first) && Object.isFrozen(first.compaction), true);
	// Changed: a new object with the new values; settings that went away are gone.
	await writeFile(
		join(directory, "settings.json"),
		JSON.stringify({ compaction: { enabled: false }, retry: { maxRetries: 2 } }),
	);
	await resources.reload();
	const second = resources.harnessSettings();
	assert.notEqual(second, first);
	assert.deepEqual(second, { retry: { maxRetries: 2 }, compaction: { enabled: false } });
	assert.equal(resources.harnessSettings(), second);
	// A load that changed nothing keeps the object.
	await resources.reload();
	assert.equal(resources.harnessSettings(), second);
	// An invalid file keeps the last valid settings.
	await writeFile(join(directory, "settings.json"), "{ not json");
	await resources.reload();
	await resources.reload();
	assert.equal(resources.harnessSettings(), second);
});
