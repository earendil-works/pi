// A failed start's result (`src/start-result.ts`): kept in the state folder as version 1, read back, forgotten; a
// message or a file of another shape (not JSON, `null`, a time no date has) is no failure; its lines name each
// problem's file and place.

import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
	asStartFailure,
	forgetStartFailure,
	keepStartFailure,
	lastStartFailure,
	START_FILE,
	type StartFailure,
	startFailureLines,
} from "../src/start-result.ts";

const FAILURE: StartFailure = {
	code: "config",
	problems: [{ path: "/etc/pi/pi.json", at: "line 3, column 17", text: "not valid JSON" }, { text: "nowhere" }],
};

describe("a failed start's result", () => {
	it("is kept as version 1, read back, and forgotten", async (t) => {
		const dir = await mkdtemp(join(tmpdir(), "pi-roam-start-result-"));
		t.after(() => rm(dir, { recursive: true, force: true }));
		assert.equal(await lastStartFailure(dir), undefined, "none before a failure");
		await keepStartFailure(dir, FAILURE);
		const kept = JSON.parse(await readFile(join(dir, START_FILE), "utf8"));
		assert.equal(kept.v, 1);
		assert.deepEqual((await lastStartFailure(dir))?.failure, FAILURE);
		await forgetStartFailure(dir);
		assert.equal(await lastStartFailure(dir), undefined);
		await forgetStartFailure(dir);
	});

	it("is none for a file of another version or shape", async (t) => {
		const dir = await mkdtemp(join(tmpdir(), "pi-roam-start-result-"));
		t.after(() => rm(dir, { recursive: true, force: true }));
		await writeFile(join(dir, START_FILE), JSON.stringify({ v: 2, at: 1, failure: FAILURE }));
		assert.equal(await lastStartFailure(dir), undefined);
		await writeFile(join(dir, START_FILE), JSON.stringify({ v: 1, at: 1, failure: { code: "x", problems: [] } }));
		assert.equal(await lastStartFailure(dir), undefined);
		// Astra and Opus, code review: `null` and a file that isn't JSON threw out of `pi-roam start` and `pi-roam
		// status`.
		for (const text of ["null", "{ not json", '"v"', JSON.stringify({ v: 1, at: 1e300, failure: FAILURE })]) {
			await writeFile(join(dir, START_FILE), text);
			assert.equal(await lastStartFailure(dir), undefined, `no kept failure in ${text}`);
		}
	});

	it("takes a message only of its shape", () => {
		assert.deepEqual(asStartFailure(FAILURE), FAILURE);
		assert.equal(asStartFailure({ code: "config", problems: [{ path: 1, text: "x" }] }), undefined);
		assert.equal(asStartFailure("listening"), undefined);
	});

	it("says each problem with its file and place", () => {
		assert.deepEqual(startFailureLines(FAILURE), ["/etc/pi/pi.json line 3, column 17: not valid JSON", "nowhere"]);
	});
});
